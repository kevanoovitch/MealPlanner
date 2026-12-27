using MealPlanner.Api.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace MealPlanner.Api.Migrations;

[DbContext(typeof(MealPlannerDbContext))]
[Migration("20261227000000_AddPlannerState")]
public class AddPlannerState : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) =>
        migrationBuilder.Sql("""
            CREATE TABLE PlannerState (
                Id INTEGER PRIMARY KEY CHECK (Id = 1),
                Revision INTEGER NOT NULL,
                Plan TEXT
            );
            INSERT INTO PlannerState VALUES (1, 0, NULL);
            """);

    protected override void Down(MigrationBuilder migrationBuilder) =>
        migrationBuilder.Sql("DROP TABLE PlannerState;");
}
