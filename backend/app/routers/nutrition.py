"""Calorie and macro tracking. See docs/nutrition-api.md for the contract."""

from fastapi import APIRouter

router = APIRouter(prefix="/nutrition", tags=["nutrition"])
