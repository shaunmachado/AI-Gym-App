"""All ORM models, imported here so `Base.metadata` is complete (Alembic relies on this)."""

from app.models.ai import (
    AIConversation,
    AIMemory,
    AIMessage,
    AIRecommendation,
    KnowledgeChunk,
    KnowledgeDocument,
)
from app.models.base import Base
from app.models.body import BodyMeasurement, RecoveryLog
from app.models.exercise import Exercise, ExerciseMuscle, ExercisePreference, MuscleGroup, exercise_alternatives
from app.models.nutrition import Food, FoodLogEntry, NutritionTarget
from app.models.nutrition_library import Recipe, RecipeIngredient, SavedFood, SavedMeal, SavedMealItem
from app.models.program import ProgramVersion, TemplateExercise, WorkoutProgram, WorkoutTemplate
from app.models.user import RefreshToken, User, UserGoal, UserPreferences, UserProfile
from app.models.workout import PersonalRecord, WorkoutExercise, WorkoutSession, WorkoutSet

__all__ = [
    "AIConversation",
    "AIMemory",
    "AIMessage",
    "AIRecommendation",
    "Base",
    "BodyMeasurement",
    "Exercise",
    "Food",
    "FoodLogEntry",
    "ExerciseMuscle",
    "ExercisePreference",
    "KnowledgeChunk",
    "KnowledgeDocument",
    "MuscleGroup",
    "NutritionTarget",
    "PersonalRecord",
    "ProgramVersion",
    "Recipe",
    "RecipeIngredient",
    "RecoveryLog",
    "RefreshToken",
    "SavedFood",
    "SavedMeal",
    "SavedMealItem",
    "TemplateExercise",
    "User",
    "UserGoal",
    "UserPreferences",
    "UserProfile",
    "WorkoutExercise",
    "WorkoutProgram",
    "WorkoutSession",
    "WorkoutSet",
    "WorkoutTemplate",
    "exercise_alternatives",
]
