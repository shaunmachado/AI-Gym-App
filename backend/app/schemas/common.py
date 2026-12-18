"""Schemas shared across features."""

from pydantic import BaseModel, ConfigDict


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Page[T](BaseModel):
    """A page of results. `total` counts all matches, not just this page."""

    items: list[T]
    total: int
    limit: int
    offset: int
