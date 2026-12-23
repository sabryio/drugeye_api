"""Output ports (interfaces) that infrastructure adapters implement."""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from drugeye.domain.models import DrugDetails, DrugRecord, ImageInfo, SearchButton


@runtime_checkable
class DrugCatalog(Protocol):
    """Remote drug catalog used by the application layer.

    Implementations live in the infrastructure layer and translate these
    domain-typed calls into HTTP requests and HTML parsing.
    """

    def search(self, term: str, button: SearchButton) -> list[DrugRecord]:
        """Search for drugs by name using a form submit button."""
        ...

    def get_details(self, drug_name: str) -> DrugDetails:
        """Fetch the "more" details page for a drug name."""
        ...

    def get_similars(self, gname: str) -> list[DrugRecord]:
        """Fetch drugs sharing the same generic/group (``geno`` page)."""
        ...

    def get_alternatives(self, gname: str) -> list[DrugRecord]:
        """Fetch alternative drugs (``alto`` page)."""
        ...

    def get_image_info(self, gname: str, *, check_exists: bool = False) -> ImageInfo:
        """Return custom image URLs and optionally check whether the image exists."""
        ...
