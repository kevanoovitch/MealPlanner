import "./App.css";
import RecipeCard from './components/RecipeCard.tsx'
import MealColumn from './components/MealColumn.tsx'
import RecipePicker from './components/RecipePicker.tsx'
import IngredientForm from "./components/IngredientFrom.tsx";
import RecipeFrom from "./components/RecipeForm.tsx";


import type { Ingredient, Recipe, Meal, MealPlanSummary, SavedMealPlan as SavedMealPlan } from "./types/mealPlanner";
import { calculateRecipeNutrition } from "./utils/nutrition";

import { useState, useEffect, useRef } from "react";
import NutritionBar from "./components/NutritionBar.tsx";

import { getIngredients, createIngredient, updateIngredient, deleteIngredient } from './api/ingredients'

import { getRecipes, createRecipe, updateRecipe, deleteRecipe } from "./api/recipes.ts";

import ShoppingList from './components/ShoppingList'

import {
  getMealPlans,
  getMealPlan,
  updateMealPlan,
  createMealPlan,
} from './api/mealPlans'


const initialMeals: Meal[] = [
  {
    id: 'Breakfast',
    title: 'Breakfast',
    recipes: [],
  },
  { id: 'snack-1', title: 'Snack 1', recipes: [] },
  { id: 'lunch', title: 'Lunch', recipes: [] },
  { id: 'dinner', title: 'Dinner', recipes: [] },
  { id: 'snack-2', title: 'Snack 2', recipes: [] },

]

const initialTargets = {
  calories: 2500,
  protein: 180,
};

// ### Handler functions ### //

function isMealPlan(value: unknown): value is Meal[] {
  return (
    Array.isArray(value) &&
    value.every(
      (meal) =>
        meal !== null &&
        typeof meal === 'object' &&
        typeof meal.id === 'string' &&
        typeof meal.title === 'string' &&
        Array.isArray(meal.recipes) &&
        meal.recipes.every(
          (item: unknown) =>
            item != null &&
            typeof item === 'object' &&
            'recipeId' in item &&
            typeof item.recipeId === 'string' &&
            'quantity' in item &&
            typeof item.quantity === 'number' &&
            Number.isSafeInteger(item.quantity) &&
            item.quantity >= 1,
        ),
    )
  )
}

function isIngredient(value: unknown): value is Ingredient {
  if (
    value === null ||
    typeof value !== 'object' ||
    !('id' in value) ||
    typeof value.id !== 'string' ||
    !value.id.trim() ||
    !('name' in value) ||
    typeof value.name !== 'string' ||
    !value.name.trim()
  ) {
    return false
  }

  const fields = [
    'kcalPer100g',
    'proteinPer100g',
    'sugarPer100g',
    'fatPer100g',
  ] as const

  return fields.every((field) => {

    if (!(field in value)) {
      return false
    }

    const amount = (value as Record<string, unknown>)[field]

    return (
      typeof amount === 'number' &&
      Number.isFinite(amount) &&
      amount >= 0 &&
      (field === 'kcalPer100g' || amount <= 100)
    )
  })
}

function isRecipe(value: unknown): value is Recipe {
  if (
    value === null ||
    typeof value !== 'object' ||
    !('id' in value) ||
    typeof value.id !== 'string' ||
    !value.id.trim() ||
    !('name' in value) ||
    typeof value.name !== 'string' ||
    !value.name.trim() ||
    !('instructions' in value) ||
    typeof value.instructions !== 'string' ||
    !value.instructions.trim() ||
    !('servings' in value) ||
    typeof value.servings !== 'number' ||
    !Number.isSafeInteger(value.servings) ||
    value.servings < 1 ||
    !('ingredients' in value) ||
    !Array.isArray(value.ingredients) ||
    value.ingredients.length === 0
  ) {
    return false
  }

  if ('imageUrl' in value && value.imageUrl !== null && typeof value.imageUrl !== 'string') {
    return false
  }

  return value.ingredients.every(
    (item: unknown) =>
      item != null &&
      typeof item === 'object' &&
      'ingredientId' in item &&
      typeof item.ingredientId === 'string' &&
      'amountGrams' in item &&
      typeof item.amountGrams === 'number' &&
      Number.isFinite(item.amountGrams) &&
      item.amountGrams > 0,
  )
}

type ExportedMealPlan = {
  version: 1
  dailyTargets: {
    calories: number
    protein: number
  }
  meals: Meal[]
}

function isExportedMealPlan(value: unknown): value is ExportedMealPlan {
  if (
    value === null ||
    typeof value !== 'object' ||
    !('version' in value) ||
    value.version !== 1 ||
    !('dailyTargets' in value) ||
    !('meals' in value)
  ) {
    return false
  }

  const targets = value.dailyTargets

  if (
    targets === null ||
    typeof targets !== 'object' ||
    !('calories' in targets) ||
    typeof targets.calories !== 'number' ||
    !Number.isFinite(targets.calories) ||
    targets.calories <= 0 ||
    !('protein' in targets) ||
    typeof targets.protein !== 'number' ||
    !Number.isFinite(targets.protein) ||
    targets.protein <= 0
  ) {
    return false
  }

  if (!isMealPlan(value.meals)) {
    return false
  }

  const MealsIds = new Set(value.meals.map((meal) => meal.id))

  return (
    value.meals.length === initialMeals.length &&
    MealsIds.size === initialMeals.length &&
    initialMeals.every((meal) => MealsIds.has(meal.id)) &&
    value.meals.every((meal) => {
      const recipeIds = meal.recipes.map((recipe) => recipe.recipeId)

      return (
        meal.title.trim().length > 0 &&
        recipeIds.every((recipeId) => recipeId.trim().length > 0) &&
        new Set(recipeIds).size === recipeIds.length
      )
    })
  )
}

function isMealPlanSummary(value: unknown): value is MealPlanSummary {
  return (
    value !== null &&
    typeof value === 'object' &&
    'id' in value &&
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    'name' in value &&
    typeof value.name === 'string' &&
    value.name.trim().length > 0
  )
}

function isSavedMealPlan(value: unknown): value is SavedMealPlan {
  return (
    isMealPlanSummary(value) &&
    'meals' in value &&
    isMealPlan(value.meals) &&
    value.meals.length > 0
  )
}

type SaveFailure = { kind: 'conflict' } | { kind: 'unconfirmed', draft: string }

async function readPlannerState(response: Response) {
  if (!response.ok) throw new Error('Could not load planner state.')
  const { revision, plan } = await response.json()
  if (!Number.isSafeInteger(revision) || revision < 0 ||
    (revision === 0 ? plan !== null : !isExportedMealPlan(plan))) {
    throw new Error('Invalid planner state. No changes were saved.')
  }
  return { revision, plan }
}

function App() {


  const [activeView, setActiveView] = useState<
    'planner' | 'recipes' | 'ingredients' | 'shopping'
  >('planner')

  const [ingredients, setIngredients] =
    useState<Ingredient[]>([])
  const [catalogsLoading, setCatalogsLoading] = useState(true)
  const [catalogsError, setCatalogsError] = useState('')

  const [recipeSearch, setRecipeSearch] = useState('')

  const [ingredientSearch, setIngredientSearch] = useState('')

  const [importMessage, setImportMessage] = useState('')


  const [recipeCatalog, setRecipeCatalog] = useState<Recipe[]>([])
  const [recipeFormOpen, setRecipeFromOpen] = useState(false)

  const [editingRecipeId, setEditingRecipeId] = useState<string | null>(null)

  const editingRecipe = recipeCatalog.find(
    (recipe) => recipe.id === editingRecipeId,
  )

  const [deletingIngredientId, setDeletingIngredientId] =
    useState<string | null>(null)

  const [ingredientDeleteError, setIngredientDeleteError] = useState('')

  const [deletingRecipeId, setDeletingRecipeId] =
    useState<string | null>(null)

  const [recipeDeleteError, setRecipeDeleteError] = useState('')

  const [savedPlans, setSavedPlans] = useState<MealPlanSummary[]>([])
  const [selectedPlanId, setSelectedPlanId] = useState('')
  const [plansLoading, setPlansLoading] = useState(true)
  const [plansError, setPlansError] = useState('')
  const [planLoading, setPlanLoading] = useState(false)

  const [activePlan, setActivePlan] = useState<MealPlanSummary | null>(null)
  const [planSaving, setPlanSaving] = useState(false)

  const [newPlanName, setNewPlanName] = useState('')




  async function saveRecipe(draft: Omit<Recipe, 'id'>): Promise<void> {

    const recipeId = editingRecipeId

    const saved = recipeId === null
      ? await createRecipe(draft)
      : await updateRecipe(recipeId, draft)

    if (!isRecipe(saved)) {
      throw new Error('The API returned invalid recipe data.')
    }

    setRecipeCatalog((current) => {
      const updated = recipeId === null
        ? [...current, saved]
        : current.map((recipe) =>
          recipe.id === recipeId ? saved : recipe,
        )

      return updated.sort((first, second) =>
        first.name.localeCompare(second.name),
      )
    })

    setRecipeFromOpen(false)
    setEditingRecipeId(null)

  }


  const availableRecipies = recipeCatalog.filter((recipe) =>
    recipe.ingredients.every((item) =>
      ingredients.some((ingredient) => ingredient.id === item.ingredientId),
    ),
  )

  const recipes = availableRecipies.map((recipe) => {
    const nutrition = calculateRecipeNutrition(recipe, ingredients);


    return {
      id: recipe.id,
      name: recipe.name,
      calories: nutrition.calories / recipe.servings,
      protein: nutrition.protein / recipe.servings,
    };
  });



  const [selectedRecipeId, setSelectedRecipeId] = useState<string | null>(null)

  const [draggedRecipe, setDraggedRecipe] = useState<{
    mealId: string
    recipeId: string
  } | null>(null)

  const selectedRecipe = recipeCatalog.find(
    (recipe) => recipe.id === selectedRecipeId,
  )
  const [ingredientFormOpen, setIngredientFormOpen] = useState(false)

  const [editingIngredientId, setEditingIngredientId] =
    useState<string | null>(null)

  const editingIngredient = ingredients.find(
    (ingredient) => ingredient.id === editingIngredientId,
  )

  const detailsRef = useRef<HTMLDialogElement>(null)

  const [meals, setMeals] = useState<Meal[]>(() => {
    try {
      const stored = localStorage.getItem('mealplanner.meals')

      if (stored !== null) {
        const parsed: unknown = JSON.parse(stored)

        if (isMealPlan(parsed)) {
          return parsed
        }
      }
    } catch {
      console.warn('Could not load saved meals.')
    }
    return initialMeals
  })

  const [dailyTargets, setDailyTargets] = useState(() => {

    try {
      const stored = localStorage.getItem('mealplanner.targets')

      if (!stored) {
        return initialTargets
      }

      const parsed = JSON.parse(stored)

      if (
        typeof parsed?.calories === 'number' &&
        Number.isFinite(parsed.calories) &&
        parsed.calories > 0 &&
        typeof parsed?.protein === 'number' &&
        Number.isFinite(parsed.protein) &&
        parsed.protein > 0
      ) {
        return {
          calories: parsed.calories,
          protein: parsed.protein,
        }
      }
    } catch {
      // Fall back to defaults if storage is unavailable or invalid
    }
    return initialTargets
  })
  const revision = useRef(0)
  const writing = useRef(false)
  const [savedDraft, setSavedDraft] = useState('')
  const [saveFailure, setSaveFailure] = useState<SaveFailure | null>(null)
  const [checkingSave, setCheckingSave] = useState(false)
  const draft = JSON.stringify({ version: 1, dailyTargets, meals })

  const [settingsOpen, setSettingsOpen] = useState(false)

  const displayedMeals = meals.map((meal) => ({
    ...meal,
    recipes: meal.recipes.flatMap((plannedRecipe) => {
      const recipe = recipes.find(
        (recipe) => recipe.id === plannedRecipe.recipeId,
      )

      if (!recipe) {
        return []
      }

      return [{
        ...recipe,
        quantity: plannedRecipe.quantity,
      }]
    }),
  }))

  { /* Effects */ }

  useEffect(() => {
    const controller = new AbortController()

    async function loadPlans() {
      try {
        const data = await getMealPlans(controller.signal)

        if (!Array.isArray(data) || !data.every(isMealPlanSummary)) {
          throw new Error('The API returned invalid meal-plan data.')
        }

        if (!controller.signal.aborted) {
          setSavedPlans(data)
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setPlansError(
            error instanceof Error
              ? error.message
              : 'Could not load meal plans.'
          )
        }
      } finally {
        if (!controller.signal.aborted) {
          setPlansLoading(false)
        }
      }
    }

    void loadPlans()

    return () => controller.abort()

  }, [])

  useEffect(() => {
    const dialog = detailsRef.current

    if (!dialog) {
      return
    }

    if (selectedRecipe && !dialog.open) {
      dialog.showModal()
    } else if (!selectedRecipe && dialog.open) {
      dialog.close()
    }
  }, [selectedRecipe])

  useEffect(() => {

    const controller = new AbortController()

    async function loadCatalogs() {
      try {
        const [ingredientData, recipeData, response] = await Promise.all([
          getIngredients(controller.signal),
          getRecipes(controller.signal),
          fetch('/api/planner-state', { signal: controller.signal, cache: 'no-store' }),
        ])

        if (
          !Array.isArray(ingredientData) ||
          !ingredientData.every(isIngredient)
        ) {
          throw new Error('The API returned invalid ingredient data.')
        }

        if (
          !Array.isArray(recipeData) ||
          !recipeData.every(isRecipe)
        ) {
          throw new Error("The API returned invalid recipe data.")
        }


        if (!controller.signal.aborted) {
          const { revision: current, plan } = await readPlannerState(response)
          if (controller.signal.aborted) return
          revision.current = current
          if (plan) {
            setMeals(plan.meals)
            setDailyTargets(plan.dailyTargets)
            setSavedDraft(JSON.stringify({ version: 1, dailyTargets: plan.dailyTargets, meals: plan.meals }))
          }
          setIngredients(ingredientData)
          setRecipeCatalog(recipeData)
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setCatalogsError(
            error instanceof Error
              ? error.message
              : 'Could not load catalogs.'
          )
        }
      } finally {
        if (!controller.signal.aborted) {
          setCatalogsLoading(false)
        }
      }
    }

    void loadCatalogs()

    return () => controller.abort()
  }, [])

  // ### Change quantity ### 

  function changeQuantity(
    mealId: string,
    recipeId: string,
    change: number
  ) {
    setMeals((currentMeals) => currentMeals.map((meal) => {
      if (meal.id !== mealId) {
        return meal
      }

      return {
        ...meal,
        recipes: meal.recipes.map((recipe) => {
          if (recipe.recipeId !== recipeId) {
            return recipe
          }

          return {
            ...recipe,
            quantity: Math.max(1, recipe.quantity + change),
          }
        }),
      }
    }),)
  }


  // ### Drag move func ### 

  function moveRecipe(
    sourceMealId: string,
    targetMealId: string,
    recipeId: string
  ) {
    if (sourceMealId == targetMealId) {
      return
    }

    setMeals((currentMeals) => {
      const source = currentMeals.find((meal) => meal.id === sourceMealId)
      const movingRecipe = source?.recipes.find(
        (recipe) => recipe.recipeId === recipeId,
      )

      if (
        !movingRecipe ||
        !currentMeals.some((meal) => meal.id === targetMealId)
      ) {
        return currentMeals
      }

      return currentMeals.map((meal) => {
        if (meal.id === sourceMealId) {
          return {
            ...meal,
            recipes: meal.recipes.filter(
              (recipes) => recipes.recipeId !== recipeId,
            ),
          }
        }


        if (meal.id === targetMealId) {
          const alreadyAdded = meal.recipes.some(
            (recipe) => recipe.recipeId === recipeId,
          )

          return {
            ...meal,
            recipes: alreadyAdded
              ? meal.recipes.map((recipe) =>
                recipe.recipeId === recipeId
                  ? {
                    ...recipe,
                    quantity: recipe.quantity + movingRecipe?.quantity,
                  }
                  : recipe,
              )
              : [...meal.recipes, { ...movingRecipe }],
          }
        }

        return meal
      })
    })
  }


  // ### Adding button ### 

  function addRecipe(mealId: string, recipeId: string) {
    // Look up the recipe in the catalog: it has an "id", 
    const recipeToAdd = recipes.find(
      (recipe) => recipe.id === recipeId,
    )

    if (!recipeToAdd) {
      return
    }

    setMeals((currentMeals) =>
      currentMeals.map((meal) => {
        if (meal.id !== mealId) {
          return meal
        }

        // A placement inside a meal has a "recipeId"
        const alreadyAdded = meal.recipes.some(
          (plannedRecipe) => plannedRecipe.recipeId === recipeId,
        )

        if (alreadyAdded) {
          return meal
        }

        return {
          ...meal,
          recipes: [
            ...meal.recipes,
            { recipeId: recipeToAdd.id, quantity: 1 },
          ],
        }
      }),
    )
  }

  // ### Remove button ### 

  function removeRecipe(mealId: string, recipeId: string) {
    setMeals((currentMeals) =>
      currentMeals.map((meal) => {
        if (meal.id !== mealId) {
          return meal
        }

        return {
          ...meal,
          recipes: meal.recipes.filter(
            (recipe) => recipe.recipeId !== recipeId
          ),
        }
      }),
    )
  }

  // ### Export meal plan as JSON ### 

  function exportMealPlan() {
    const plan = {
      version: 1,
      dailyTargets,
      meals,
    }

    const json = JSON.stringify(plan, null, 2)
    const file = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(file)

    const link = document.createElement('a')
    link.href = url
    link.download = 'meal-plan.json'
    document.body.appendChild(link)
    link.click()
    link.remove()
  }

  // ### Import meal plan as JSON ### 

  async function importMealPlan(file: File) {
    setImportMessage('')

    try {
      const text = await file.text()
      const parsed: unknown = JSON.parse(text)

      if (!isExportedMealPlan(parsed)) {
        setImportMessage('This file is not a supported meal plan.')
        return
      }

      const availableRecipeIds = new Set(
        recipeCatalog.map((recipe) => recipe.id),
      )

      const missingRecipeIds = [
        ...new Set(
          parsed.meals.flatMap((meal) =>
            meal.recipes
              .filter((recipe) => !availableRecipeIds.has(recipe.recipeId))
              .map((recipe) => recipe.recipeId),
          ),
        ),
      ]

      if (missingRecipeIds.length > 0) {
        setImportMessage(
          `Cannot import: these recipes are msising from your catalog: ${missingRecipeIds.join('. ')
          }. Your current plan has not changed. `,
        )
        return
      }
      const confirmed = window.confirm(`Recplace your current meals and saved daily targets with this plan?`,)

      if (!confirmed) {
        setImportMessage(`Import cancelled. Your current plan has not changed.`)
        return
      }

      setMeals(parsed.meals)
      setActivePlan(null)
      setDailyTargets(parsed.dailyTargets)
      setSettingsOpen(false)
      setImportMessage('Meal plan imported.')

    } catch {
      setImportMessage(
        `Could not read this meal plan. Chose valid JSON export. Your current plan has not changed`
      )
    }
  }

  async function removeCatalogRecipe(
    recipeId: string,
    recipeName: string,
  ): Promise<void> {
    if (deletingRecipeId !== null) {
      return
    }

    if (!window.confirm(
      `Permanently delete "${recipeName}" and remove it form your current meals and all saved meal plan?`,
    )) {
      return
    }

    setDeletingRecipeId(recipeId)
    setRecipeDeleteError('')

    try {
      await deleteRecipe(recipeId)

      setRecipeCatalog((current) =>
        current.filter((recipe) => recipe.id !== recipeId),
      )

      setMeals((current) =>
        current.map((meal) => ({
          ...meal,
          recipes: meal.recipes.filter(
            (recipe) => recipe.recipeId !== recipeId,
          ),
        })),
      )
      setSelectedRecipeId((current) =>
        current === recipeId ? null : current,
      )
    } catch (error) {
      setRecipeDeleteError(
        error instanceof Error
          ? error.message
          : 'Could not delete recipe.',
      )
    } finally {
      setDeletingRecipeId(null)
    }
  }





  // ### Totals overhead bar ### 

  const mealColors: Record<string, string> = {
    Breakfast: '#d97706',
    'snack-1': '#7c3aed',
    lunch: '#0281c7',
    dinner: '#059669',
    'snack-2': '#db2777',
  }

  const mealNutrition = displayedMeals.map((meal) => ({
    id: meal.id,
    title: meal.title,
    color: mealColors[meal.id] ?? '#64748b',
    calories: meal.recipes.reduce(
      (total, recipe) => total + recipe.calories * recipe.quantity, 0,),
    protein: meal.recipes.reduce(
      (total, recipe) => total + recipe.protein * recipe.quantity, 0,),
  }))


  const dailyTotals = displayedMeals.reduce(
    (totals, meal) => {
      for (const recipe of meal.recipes) {
        totals.calories += recipe.calories * recipe.quantity;
        totals.protein += recipe.protein * recipe.quantity;
      }

      return totals;
    },
    { calories: 0, protein: 0 },
  );

  const overCalorieBudget = dailyTotals.calories > dailyTargets.calories

  const largestCardCalories = displayedMeals.reduce(
    (largest, meal) =>
      meal.recipes.reduce(
        (mealLargest, recipe) =>
          Math.max(mealLargest, recipe.calories * recipe.quantity),
        largest,
      ),
    0,
  )

  // The legacy browser values seed an empty database only. Serialize writes
  // so edits during a request are picked up after its revision is confirmed.
  const [savingDraft, setSavingDraft] = useState(false)
  const pending = savingDraft || saveFailure !== null || draft !== savedDraft

  async function retrySave() {
    if (checkingSave || saveFailure?.kind !== 'unconfirmed') return
    setCheckingSave(true)
    try {
      // A lost response can mean the PUT already committed. Never resubmit
      // over a different plan, even if the user edited again while offline.
      const state = await readPlannerState(
        await fetch('/api/planner-state', { cache: 'no-store' }),
      )
      if (state.revision !== revision.current) {
        if (state.revision !== revision.current + 1 ||
          JSON.stringify(state.plan) !== saveFailure.draft) {
          setSaveFailure({ kind: 'conflict' })
          return
        }
        revision.current = state.revision
        setSavedDraft(saveFailure.draft)
      }
      // The effect will save only changes made since the confirmed draft.
      setSaveFailure(null)
    } catch {
      // Keep the original failure and export option until we can verify.
    } finally {
      setCheckingSave(false)
    }
  }

  useEffect(() => {
    // A fast response can release the ref before React runs the effect for
    // the in-flight render. Wait for the settled state as well.
    if (catalogsLoading || catalogsError || saveFailure || savingDraft ||
      writing.current || draft === savedDraft) return
    writing.current = true
    setSavingDraft(true)
    void fetch('/api/planner-state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: revision.current, plan: JSON.parse(draft) }),
    }).then(response => {
      if (response.status === 409) {
        setSaveFailure({ kind: 'conflict' })
        return
      }
      if (response.status !== 204) throw new Error()
      revision.current++
      setSavedDraft(draft)
    }).catch(() => {
      setSaveFailure({ kind: 'unconfirmed', draft })
    }).finally(() => {
      writing.current = false
      setSavingDraft(false)
    })
  }, [catalogsLoading, catalogsError, draft, savedDraft, saveFailure, savingDraft])

  useEffect(() => {
    if (!pending || catalogsLoading || catalogsError) return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [pending, catalogsLoading, catalogsError])

  { /* Async add, create ingredient functions */ }

  async function addIngredient(
    values: Omit<Ingredient, 'id'>,
  ): Promise<Ingredient> {
    const created = await createIngredient(values)

    if (!isIngredient(created)) {
      throw new Error('The API returned invalid ingredient data.')
    }

    setIngredients((current) => [...current, created])

    return created
  }

  async function saveIngredient(
    values: Omit<Ingredient, 'id'>,
  ): Promise<void> {
    if (editingIngredientId === null) {

      await addIngredient(values)

    } else {
      const updated = await updateIngredient(editingIngredientId, values)

      if (!isIngredient(updated)) {
        throw new Error("The API returned invalid ingredient data.")
      }

      setIngredients((current) =>
        current
          .map((ingredient) =>
            ingredient.id === updated.id ? updated : ingredient,
          )
          .sort((first, second) => first.name.localeCompare(second.name)),
      )
    }

    setIngredientFormOpen(false)
    setEditingIngredientId(null)
  }

  async function removeIngredient(ingredient: Ingredient): Promise<void> {
    if (deletingIngredientId !== null) {
      return
    }

    if (!window.confirm(`Permanently delete "${ingredient.name}"?`)) {
      return
    }

    setDeletingIngredientId(ingredient.id)
    setIngredientDeleteError('')

    try {
      await deleteIngredient(ingredient.id)

      setIngredients((current) =>
        current.filter((item) => item.id !== ingredient.id),
      )
    } catch (error) {

      setIngredientDeleteError(
        error instanceof Error
          ? error.message
          : 'Could not delete ingredient.',
      )
    } finally {
      setDeletingIngredientId(null)
    }

  }



  const filteredRecipes = recipes.filter((recipie) =>
    recipie.name.toLowerCase().includes(recipeSearch.trim().toLowerCase()),
  )

  const filteredIngredients = ingredients.filter((ingredient) =>

    ingredient.name.toLowerCase().includes(
      ingredientSearch.trim().toLowerCase(),
    ),
  )

  if (catalogsLoading) {
    return <main><p role="status">Loading catalogs...</p></main>
  }

  if (catalogsError) {
    return (
      <main>
        <p role="alert">{catalogsError}</p>
        <p>Check that the API is running, then refresh.</p>
      </main>
    )
  }

  async function loadSelectedPlan(): Promise<void> {
    if (!selectedPlanId || planLoading) {
      return

    }

    setPlanLoading(true)
    setPlansError('')

    try {
      const plan = await getMealPlan(selectedPlanId)

      if (!isSavedMealPlan(plan)) {
        throw new Error('The API returned invalid meal-plan data.')
      }
      const availableRecipeIds = new Set(
        recipeCatalog.map((recipe) => recipe.id),
      )

      const hasMissingRecipes = plan.meals.some((meal) =>
        meal.recipes.some(
          (entry) => !availableRecipeIds.has(entry.recipeId),
        ),
      )

      if (hasMissingRecipes) {
        throw new Error(
          'This plan contains recipes unavailable in your catalog. Refresh the page and try again.'
        )
      }

      if (!window.confirm(
        `Load "${plan.name}" and replace your current meals? Unsaved meal changes will be lost.`,
      )) {
        return
      }

      const loadedMeals = initialMeals.map((defaultMeal) => {
        const savedMeal = plan.meals.find(
          (meal) => meal.id === defaultMeal.id,
        )

        return savedMeal ?? {
          ...defaultMeal,
          recipes: [],
        }
      })

      setMeals(loadedMeals)

      setActivePlan({ id: plan.id, name: plan.name })


    } catch (error) {
      setPlansError(
        error instanceof Error
          ? error.message
          : 'Could not load this meal plan.',
      )
    } finally {
      setPlanLoading(false)
    }
  }

  async function saveCurrentPlan(): Promise<void> {
    if (activePlan === null || planSaving || planLoading) {
      return
    }

    setPlanSaving(true)
    setPlansError('')

    try {
      const saved = await updateMealPlan(activePlan.id, {
        name: activePlan.name,
        meals,
      })

      if (!isMealPlanSummary(saved)) {
        throw new Error('The API returned invalid meal-plan data.')
      }

      setActivePlan(saved)
      setSavedPlans((current) =>
        current.map((plan) => plan.id === saved.id ? saved : plan),
      )

    } catch (error) {
      setPlansError(
        error instanceof Error
          ? error.message
          : 'Could not save this meal plan.'
      )
    } finally {
      setPlanSaving(false)
    }
  }

  async function saveAsNewPlan(): Promise<void> {
    const name = newPlanName.trim()

    if (!name || planSaving || planLoading) {
      return
    }

    setPlanSaving(true)
    setPlansError('')

    try {
      const saved = await createMealPlan({
        name,
        meals,
      })

      if (!isMealPlanSummary(saved)) {
        throw new Error('The API returned invalid meal-plan data.')
      }

      setSavedPlans((current) =>
        [...current, saved].sort((first, second) =>
          first.name.localeCompare(second.name),
        ),
      )

      setActivePlan(saved)
      setSelectedPlanId(saved.id)
      setNewPlanName('')
    } catch (error) {
      setPlansError(
        error instanceof Error
          ? error.message
          : 'Could not create this meal plan.',
      )
    } finally {
      setPlanSaving(false)
    }
  }

  // ### App() return JSX ### 

  return (
    <main>
      <h1>Meal Planner</h1>
      {saveFailure ? (
        <p role="alert">
          {saveFailure.kind === 'conflict' ? (
            'The server plan changed. Export your edits before reloading.'
          ) : (
            <>
              Could not confirm save. Keep this tab open or export your plan.{' '}
              <button disabled={checkingSave} onClick={() => void retrySave()}>
                {checkingSave ? 'Checking save…' : 'Retry save'}
              </button>
            </>
          )}{' '}
          <button onClick={exportMealPlan}>Export edits</button>
        </p>
      ) : <small role="status">{pending ? 'Saving…' : 'Saved to server'}</small>}

      { /* Navigation bar */}

      <nav aria-label="Main navigation" className="main-nav">
        <button
          type="button"

          aria-current={activeView === 'planner' ? 'page' : undefined}
          onClick={() => setActiveView('planner')}>
          Planner
        </button>
        <button
          type="button"
          aria-current={activeView === 'recipes' ? 'page' : undefined}
          onClick={() => setActiveView('recipes')}>

          Recipes
        </button>
        <button
          type="button"
          aria-current={activeView === 'ingredients' ? 'page' : undefined}
          onClick={() => setActiveView('ingredients')}>
          ingredients
        </button>

        <button
          type="button"
          aria-current={activeView === 'shopping' ? 'page' : undefined}
          onClick={() => setActiveView('shopping')}
        >
          Shopping list
        </button>

      </nav>

      <div hidden={activeView !== 'shopping'}>
        <ShoppingList
          meals={meals}
          recipes={recipeCatalog}
          ingredients={ingredients}
        />
      </div>


      {activeView === 'planner' && (
        <>
          {/* Settings */}

          <button
            onClick={() => setSettingsOpen((open) => !open)}
            aria-expanded={settingsOpen}
          >
            Settings
          </button>

          {settingsOpen && (
            <>
              <form
                onSubmit={(event) => {
                  event.preventDefault()

                  const formData = new FormData(event.currentTarget)
                  const calories = Number(formData.get('calories'))
                  const protein = Number(formData.get('protein'))

                  if (
                    !Number.isFinite(calories) ||
                    !Number.isFinite(protein) ||
                    calories <= 0 ||
                    protein <= 0
                  ) {
                    return
                  }

                  setDailyTargets({ calories, protein })
                  setSettingsOpen(false)
                }}
              >

                <label>

                  Daily calories (kcal)
                  <input
                    name="calories"
                    type="number"
                    min="1"
                    step="1"
                    required
                    defaultValue={dailyTargets.calories}
                  />
                </label>

                <label>

                  Daily Protein (g)
                  <input
                    name="protein"
                    type="number"
                    min="1"
                    step="1"
                    required
                    defaultValue={dailyTargets.protein}
                  />
                </label>
                <button type="submit">Save targets</button>

                <button type="button" onClick={exportMealPlan}>
                  Export plan
                </button>


              </form>

              {/* Import plan fragment */}

              <label>
                Import plan
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0]
                    event.currentTarget.value = ''

                    if (file) {
                      void importMealPlan(file)
                    }
                  }}
                />
              </label>
            </>
          )}

          {importMessage && <p role="status">{importMessage}</p>}

          <div>
            <label>
              Saved meal plan{' '}
              <select
                value={selectedPlanId}
                onChange={(event) => setSelectedPlanId(event.target.value)}
                disabled={plansLoading || planLoading || planSaving || savedPlans.length === 0}
              >
                <option value="">
                  {plansLoading ? 'Loading plans...' : 'Choose a plan'}
                </option>

                {savedPlans.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.name}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={() => void loadSelectedPlan()}
              disabled={plansLoading || planLoading || planSaving || !selectedPlanId}
            >
              {planLoading ? 'Loading...' : 'Load plan'}
            </button>

            <button
              type="button"
              onClick={() => void saveCurrentPlan()}
              disabled={activePlan === null || planLoading || planSaving}
            >
              {planSaving ? 'Saving...' : 'Save Changes'}
            </button>

            <label>
              New plan name{' '}
              <input
                type="text"
                value={newPlanName}
                onChange={(event) => setNewPlanName(event.target.value)}
                disabled={planLoading || planSaving}
                placeholder="For example, Week C"
              />
            </label>

            <button
              type="button"
              onClick={() => void saveAsNewPlan()}
              disabled={
                plansLoading ||
                planLoading ||
                planSaving ||
                !newPlanName.trim()
              }
            >
              Save as new plan
            </button>

            <p>
              {activePlan
                ? `Editing: ${activePlan.name}`
                : 'Current meals have not been linked to save plan.'}
            </p>
            {!plansLoading && !plansError && savedPlans.length === 0 && (
              <p>No saved meal plan yet.</p>
            )}

            {plansError && <p role="alert">{plansError}</p>}
          </div>

          {/* Nutrition summary Bar */}

          <div className="nutrition-summary">

            <NutritionBar
              label="Calories"
              unit="kcal"
              target={dailyTargets.calories}
              mode="budget"
              segments={mealNutrition.map((meal) => ({
                ...meal,
                value: meal.calories,
              }))}
            />

            <NutritionBar
              label="Protein"
              unit="g"
              target={dailyTargets.protein}
              mode="goal"
              segments={mealNutrition.map((meal) => ({
                ...meal,
                value: meal.protein,
              }))}
            />
          </div>


          <div className="meal-grid">
            {displayedMeals.map((meal) => (
              <MealColumn
                key={meal.id}
                title={meal.title}
                color={mealColors[meal.id] ?? '#64748b'}
                canDrop={draggedRecipe !== null && draggedRecipe.mealId !== meal.id}
                onDrop={(event) => {
                  event.preventDefault()

                  if (draggedRecipe) {
                    moveRecipe(draggedRecipe.mealId, meal.id, draggedRecipe.recipeId)
                    setDraggedRecipe(null)
                  }
                }}
                calories={
                  mealNutrition.find((nutrition) => nutrition.id === meal.id)?.calories ?? 0
                }
                protein={
                  mealNutrition.find((nutrition) => nutrition.id === meal.id)?.protein ?? 0
                }
              >



                {meal.recipes.map((recipe) => (
                  <RecipeCard
                    key={recipe.id}
                    name={recipe.name}
                    quantity={recipe.quantity}
                    calories={recipe.calories}
                    protein={recipe.protein}
                    highlightCalories={
                      overCalorieBudget &&
                      recipe.calories * recipe.quantity === largestCardCalories
                    }
                    dailyCalories={dailyTotals.calories}
                    onRemove={() => removeRecipe(meal.id, recipe.id)}
                    onIncrease={() => changeQuantity(meal.id, recipe.id, 1)}
                    onDecrease={() => changeQuantity(meal.id, recipe.id, -1)}
                    onViewDetails={() => setSelectedRecipeId(recipe.id)}
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = 'move'
                      event.dataTransfer.setData('text/plain', recipe.id)
                      setDraggedRecipe({ mealId: meal.id, recipeId: recipe.id })
                    }}
                    onDragEnd={() => setDraggedRecipe(null)}
                  />
                ))}

                <RecipePicker
                  recipes={recipes}
                  selectedRecipeIds={meal.recipes.map((recipe) => recipe.id)}
                  onAdd={(recipeId) => addRecipe(meal.id, recipeId)}
                />

              </MealColumn>
            ))}
          </div>




        </>
      )}

      {activeView === 'recipes' && (
        <section>
          <h2>Recipe catalog</h2>

          {recipeDeleteError && <p role="alert">{recipeDeleteError}</p>}

          {availableRecipies.length < recipeCatalog.length && (
            <p role="alert">
              Some saved recipes reference ingredients that are unavailable.
            </p>
          )}

          <label>
            Search recipe
            <input
              type="search"
              value={recipeSearch}
              onChange={(event) => setRecipeSearch(event.target.value)}
              placeholder="Search by name"
            />
          </label>
          {recipeFormOpen ? (
            <RecipeFrom
              key={editingRecipeId ?? 'new'}
              initialRecipe={editingRecipe}
              ingredients={ingredients}
              onCancel={() => {
                setRecipeFromOpen(false)
                setEditingRecipeId(null)
              }}
              onSave={saveRecipe}
              onCreateIngredient={addIngredient}
            />
          ) : (
            <button type="button" onClick={() => {
              setEditingRecipeId(null)
              setRecipeFromOpen(true)
            }}>
              New recipe
            </button>
          )}

          <div className="recipe-catalog">
            {filteredRecipes.map((recipe) => (
              <article key={recipe.id}>
                <h3>{recipe.name}</h3>
                <p>
                  {recipe.calories.toFixed(0)} kcal ·{' '}
                  {recipe.protein.toFixed(1)} g protein per serving
                </p>
                <button
                  type="button"
                  onClick={() => setSelectedRecipeId(recipe.id)}
                >
                  Details
                </button>

                <button
                  type="button"
                  disabled={recipeFormOpen || deletingRecipeId !== null}
                  onClick={() => {
                    setEditingRecipeId(recipe.id)
                    setRecipeFromOpen(true)
                  }}
                >
                  Edit
                </button>

                <button
                  type="button"
                  disabled={recipeFormOpen || deletingRecipeId !== null}
                  onClick={() => void removeCatalogRecipe(recipe.id, recipe.name)}
                >
                  {deletingRecipeId === recipe.id ? 'Deleting...' : 'Delete'}
                </button>
              </article>
            ))}

          </div>
          {filteredRecipes.length === 0 && <p>No matching recipes.</p>}

        </section>
      )}


      {
        selectedRecipe && (

          <dialog ref={detailsRef} onCancel={() => setSelectedRecipeId(null)} aria-labelledby="recipe-details.title">
            {selectedRecipe && (
              <>

                <h2 id="recipe-details-title">{selectedRecipe.name}</h2>

                <h3>Instructions</h3>
                <p className="recipe-instructions">
                  {selectedRecipe.instructions}
                </p>
                <p>Makes {selectedRecipe.servings} serving(s)</p>

                <ul>
                  {selectedRecipe.ingredients.map((item) => {
                    const ingredient = ingredients.find((ingredient) => ingredient.id === item.ingredientId,
                    )

                    return (
                      <li key={item.ingredientId}>
                        {ingredient?.name ?? 'Unkown ingredient'}: {item.amountGrams} g
                      </li>
                    )
                  }
                  )}
                </ul>

                <button onClick={() => setSelectedRecipeId(null)}>
                  Close details
                </button>
              </>
            )}
          </dialog>
        )
      }


      {activeView === 'ingredients' && (
        <section>
          <button
            type="button"
            disabled={deletingIngredientId !== null}
            onClick={() => {
              setEditingIngredientId(null)
              setIngredientFormOpen((open) => !open)
            }}
            aria-expanded={ingredientFormOpen}
          >
            {ingredientFormOpen ? 'Cancel' : 'New ingredient'}
          </button>

          {ingredientFormOpen && (
            <IngredientForm
              key={editingIngredientId ?? 'new'}
              initialIngredient={editingIngredient}
              onAdd={saveIngredient}
            />
          )}

          <h2>Ingredient catalog</h2>

          {catalogsLoading && <p role="status">Loading ingredinets</p>}
          {catalogsError && <p role="alert">{catalogsError}</p>}

          {ingredientDeleteError && (
            <p role="alert">{ingredientDeleteError}</p>
          )}


          <label>
            Search Ingredients
            <input
              type="search"
              value={ingredientSearch}
              onChange={(event) => setIngredientSearch(event.target.value)}
              placeholder="Search by product name"
            />
          </label>

          <div className="ingredient-table-container">
            <table className="ingredient-table">
              <caption>Nutrition per 100 g</caption>
              <thead>
                <tr>
                  <th scope="col">Ingredient</th>
                  <th scope="col">Calories (kcal)</th>
                  <th scope="<col>">Proteing (g)</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredIngredients.map((ingredient) => (
                  <tr key={ingredient.id}>
                    <th scope="row">{ingredient.name}</th>
                    <td>{ingredient.kcalPer100g.toFixed(0)}</td>
                    <td>{ingredient.proteinPer100g.toFixed(1)}</td>
                    <td>
                      <button
                        type="button"
                        disabled={ingredientFormOpen || deletingIngredientId !== null}
                        onClick={() => {
                          setEditingIngredientId(ingredient.id)
                          setIngredientFormOpen(true)
                        }}
                      >
                        Edit

                      </button>

                      <button
                        type="button"
                        disabled={ingredientFormOpen || deletingIngredientId !== null}
                        onClick={() => void removeIngredient(ingredient)}
                      >
                        {deletingIngredientId === ingredient.id ? 'Deleting...' : 'Delete'}
                      </button>
                    </td>

                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!catalogsLoading &&
            !catalogsError &&
            filteredIngredients.length === 0 && (
              <p>No matching ingredients.</p>
            )}

        </section>
      )}


    </main >
  );
}

export default App;
