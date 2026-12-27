using System.Text.Json;
using MealPlanner.Api.Contracts;
using MealPlanner.Api.Data;
using Microsoft.EntityFrameworkCore;

public record Targets(double Calories, double Protein);
public record Draft(int Version, Targets DailyTargets, List<SaveMealRequest> Meals);
public record PlannerState(long Revision, Draft Plan)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public static async Task<IResult> Read(MealPlannerDbContext db)
    {
        await db.Database.OpenConnectionAsync();
        await using var command = db.Database.GetDbConnection().CreateCommand();
        command.CommandText = "SELECT Revision, Plan FROM PlannerState WHERE Id = 1";
        await using var row = await command.ExecuteReaderAsync();
        await row.ReadAsync();
        return Results.Ok(new
        {
            revision = row.GetInt64(0),
            plan = row.IsDBNull(1) ? null : JsonSerializer.Deserialize<Draft>(row.GetString(1), JsonOptions)
        });
    }

    public static async Task<IResult> Save(PlannerState state, MealPlannerDbContext db)
    {
        var plan = state.Plan;
        HashSet<string> slots = ["Breakfast", "snack-1", "lunch", "dinner", "snack-2"];
        if (plan is not { Version: 1, DailyTargets: { Calories: > 0, Protein: > 0 }, Meals: { Count: 5 } }
            || plan.Meals.Any(m => m is null || !slots.Remove(m.Id) || string.IsNullOrWhiteSpace(m.Title)
                || m.Recipes is null || m.Recipes.Any(r => r is null || r.Quantity <= 0 || r.RecipeId == Guid.Empty)
                || m.Recipes.Select(r => r.RecipeId).Distinct().Count() != m.Recipes.Count))
            return Results.BadRequest();

        var json = JsonSerializer.Serialize(plan, JsonOptions);
        var changed = await db.Database.ExecuteSqlInterpolatedAsync(
            $"UPDATE PlannerState SET Revision = Revision + 1, Plan = {json} WHERE Id = 1 AND Revision = {state.Revision}");
        return changed == 1 ? Results.NoContent() : Results.Conflict();
    }
}
