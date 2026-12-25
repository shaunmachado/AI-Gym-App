"""Enumerations shared by models, schemas and services."""

from enum import StrEnum


class WeightUnit(StrEnum):
    KG = "kg"
    LB = "lb"


class LengthUnit(StrEnum):
    CM = "cm"
    IN = "in"


class TrainingExperience(StrEnum):
    BEGINNER = "beginner"
    INTERMEDIATE = "intermediate"
    ADVANCED = "advanced"


class FitnessGoal(StrEnum):
    HYPERTROPHY = "hypertrophy"
    STRENGTH = "strength"
    FAT_LOSS = "fat_loss"
    RECOMPOSITION = "recomposition"
    ENDURANCE = "endurance"
    GENERAL_FITNESS = "general_fitness"
    ATHLETIC_PERFORMANCE = "athletic_performance"


class IntensityPreference(StrEnum):
    CONSERVATIVE = "conservative"
    MODERATE = "moderate"
    CLOSE_TO_FAILURE = "close_to_failure"


class ExerciseCategory(StrEnum):
    BARBELL = "barbell"
    DUMBBELL = "dumbbell"
    CABLE = "cable"
    MACHINE = "machine"
    SMITH_MACHINE = "smith_machine"
    BODYWEIGHT = "bodyweight"
    KETTLEBELL = "kettlebell"
    RESISTANCE_BAND = "resistance_band"
    CARDIO = "cardio"
    OTHER = "other"


class MovementPattern(StrEnum):
    HORIZONTAL_PUSH = "horizontal_push"
    VERTICAL_PUSH = "vertical_push"
    HORIZONTAL_PULL = "horizontal_pull"
    VERTICAL_PULL = "vertical_pull"
    SQUAT = "squat"
    HINGE = "hinge"
    LUNGE = "lunge"
    CARRY = "carry"
    ELBOW_FLEXION = "elbow_flexion"
    ELBOW_EXTENSION = "elbow_extension"
    SHOULDER_ISOLATION = "shoulder_isolation"
    CHEST_ISOLATION = "chest_isolation"
    KNEE_FLEXION = "knee_flexion"
    KNEE_EXTENSION = "knee_extension"
    CALF = "calf"
    CORE = "core"
    CARDIO = "cardio"
    OTHER = "other"


class Mechanics(StrEnum):
    COMPOUND = "compound"
    ISOLATION = "isolation"


class Difficulty(StrEnum):
    BEGINNER = "beginner"
    INTERMEDIATE = "intermediate"
    ADVANCED = "advanced"


class TrackingMethod(StrEnum):
    WEIGHT_REPS = "weight_reps"
    REPS_ONLY = "reps_only"
    ASSISTED_BODYWEIGHT = "assisted_bodyweight"
    WEIGHTED_BODYWEIGHT = "weighted_bodyweight"
    DURATION = "duration"
    DISTANCE_DURATION = "distance_duration"


class BodyRegion(StrEnum):
    UPPER = "upper"
    LOWER = "lower"
    CORE = "core"


class MuscleRole(StrEnum):
    PRIMARY = "primary"
    SECONDARY = "secondary"


class ExercisePreferenceStatus(StrEnum):
    PREFERRED = "preferred"
    NEUTRAL = "neutral"
    AVOID = "avoid"


class ScheduleType(StrEnum):
    WEEKLY = "weekly"
    ROTATING = "rotating"


class WorkoutStatus(StrEnum):
    IN_PROGRESS = "in_progress"
    PAUSED = "paused"
    COMPLETED = "completed"
    ABANDONED = "abandoned"


class SetType(StrEnum):
    WARMUP = "warmup"
    WORKING = "working"
    DROP = "drop"
    FAILURE = "failure"
    BACKOFF = "backoff"
    AMRAP = "amrap"


class RecordType(StrEnum):
    MAX_WEIGHT = "max_weight"
    MAX_REPS_AT_WEIGHT = "max_reps_at_weight"
    ESTIMATED_1RM = "estimated_1rm"
    MAX_SET_VOLUME = "max_set_volume"


class RecommendationType(StrEnum):
    INCREASE_WEIGHT = "increase_weight"
    INCREASE_REPS = "increase_reps"
    MAINTAIN = "maintain"
    DECREASE_WEIGHT = "decrease_weight"
    INCREASE_SETS = "increase_sets"
    DECREASE_SETS = "decrease_sets"
    INCREASE_REST = "increase_rest"
    DELOAD = "deload"
    SUBSTITUTE_EXERCISE = "substitute_exercise"
    REORDER_EXERCISES = "reorder_exercises"
    REQUEST_INFORMATION = "request_information"
    PROGRAM_CHANGE = "program_change"


class EvidenceStrength(StrEnum):
    WEAK = "weak"
    MODERATE = "moderate"
    STRONG = "strong"


class RecommendationStatus(StrEnum):
    PENDING = "pending"
    ACCEPTED = "accepted"
    REJECTED = "rejected"
    EXPIRED = "expired"
    INVALID = "invalid"


class MessageRole(StrEnum):
    USER = "user"
    ASSISTANT = "assistant"
    TOOL = "tool"
    SYSTEM = "system"


class MemoryCategory(StrEnum):
    PREFERENCE = "preference"
    GOAL = "goal"
    LIMITATION = "limitation"
    EXERCISE_PREFERENCE = "exercise_preference"
    FEEDBACK = "feedback"
    RECOMMENDATION_OUTCOME = "recommendation_outcome"
    CONVERSATION_SUMMARY = "conversation_summary"


class MemorySource(StrEnum):
    EXPLICIT = "explicit"
    INFERRED = "inferred"


class FoodSource(StrEnum):
    OPEN_FOOD_FACTS = "open_food_facts"  # looked up by barcode and cached, shared by all users
    CUSTOM = "custom"  # entered by hand, private to its owner
    RECIPE = "recipe"  # built from other foods by its owner (see models/nutrition_library.py)


class NutritionBasis(StrEnum):
    """What the per-100 nutrient values refer to: 100 g or 100 ml."""

    GRAM = "g"
    MILLILITRE = "ml"


class PortionUnit(StrEnum):
    GRAM = "g"
    MILLILITRE = "ml"
    SERVING = "serving"


class MealType(StrEnum):
    BREAKFAST = "breakfast"
    LUNCH = "lunch"
    DINNER = "dinner"
    SNACK = "snack"
