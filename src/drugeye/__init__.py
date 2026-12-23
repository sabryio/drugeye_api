"""Public API of the DrugEye client.

Typical use::

    from drugeye import create_client, configure_logging

    configure_logging(level="INFO")
    client = create_client()
    results = client.search("paracetamol")
"""

from drugeye.application.ports import DrugCatalog
from drugeye.application.service import DrugEyeService
from drugeye.domain.errors import (
    DrugEyeError,
    InvalidInputError,
    MissingViewStateError,
    UpstreamError,
)
from drugeye.domain.models import (
    DrugDetails,
    DrugRecord,
    ImageInfo,
    SearchButton,
)
from drugeye.domain.urls import (
    DEFAULT_BASE_URL,
    build_image_url,
    compute_image_name,
)
from drugeye.factory import create_catalog, create_client
from drugeye.infrastructure.logging import configure_logging
from drugeye.infrastructure.settings import DEFAULT_USER_AGENT, DrugEyeSettings

__version__ = "0.2.0"

__all__ = [
    "DEFAULT_BASE_URL",
    "DEFAULT_USER_AGENT",
    "DrugCatalog",
    "DrugDetails",
    "DrugEyeError",
    "DrugEyeService",
    "DrugEyeSettings",
    "DrugRecord",
    "ImageInfo",
    "InvalidInputError",
    "MissingViewStateError",
    "SearchButton",
    "UpstreamError",
    "__version__",
    "build_image_url",
    "compute_image_name",
    "configure_logging",
    "create_catalog",
    "create_client",
]
