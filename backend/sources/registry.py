from sources.base import BaseSource
from sources.iskur import IskurSource
from sources.kamu_ilan import (
    BakanliklarSource,
    BelediyelerSource,
    UniversitelerSource,
)
from sources.kariyer_kapisi import KariyerKapisiSource
from sources.osym import OsymSource
from sources.resmi_gazete import ResmiGazeteSource

SOURCE_REGISTRY: dict[str, BaseSource] = {
    "kariyer-kapisi": KariyerKapisiSource(),
    "resmi-gazete": ResmiGazeteSource(),
    "osym": OsymSource(),
    "bakanliklar": BakanliklarSource(),
    "universiteler": UniversitelerSource(),
    "belediyeler": BelediyelerSource(),
    "iskur": IskurSource(),
}


def get_source_collector(slug: str) -> BaseSource | None:
    return SOURCE_REGISTRY.get(slug)
