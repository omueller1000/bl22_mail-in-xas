"""Derived spectra and merging (requirements §11.3). Computed on request, never stored."""

import re
from collections.abc import Callable, Collection, Mapping

import numpy as np
from numpy.typing import NDArray

Array = NDArray[np.float64]

_ROI = {1: re.compile(r"^roi1_\d+$"), 2: re.compile(r"^roi2_\d+$")}

# Name suffix of the dead-time corrected variant of a spectrum (e.g. sdd_roi1_dtc).
DEAD_TIME_SUFFIX = "_dtc"


def _log_ratio(a: Array, b: Array) -> Array:
    with np.errstate(divide="ignore", invalid="ignore"):
        return np.log(a / b)


def _ratio(a: Array, b: Array) -> Array:
    with np.errstate(divide="ignore", invalid="ignore"):
        return a / b


def _dtf(roi: str) -> str:
    """The dead-time factor channel of a ROI channel's detector element: roi1_3 -> DTF_3."""
    return "DTF_" + roi.split("_", 1)[1]


def _has_rois(n: int, corrected: bool) -> Callable[[Collection[str]], bool]:
    """i0 and at least one ROI n channel; corrected: also the DTF of every such element."""

    def check(names: Collection[str]) -> bool:
        rois = [name for name in names if _ROI[n].match(name)]
        if "i0" not in names or not rois:
            return False
        return not corrected or all(_dtf(roi) in names for roi in rois)

    return check


def _roi_sum(n: int, corrected: bool) -> Callable[[Mapping[str, Array]], Array]:
    """Σ roi_n / i0; corrected: each element's ROI rate multiplied by its DTF first."""

    def compute(channels: Mapping[str, Array]) -> Array:
        rois = [
            v * channels[_dtf(name)] if corrected else v
            for name, v in channels.items()
            if _ROI[n].match(name)
        ]
        return _ratio(np.sum(rois, axis=0), channels["i0"])

    return compute


def _has(*needed: str) -> Callable[[Collection[str]], bool]:
    return lambda names: all(n in names for n in needed)


# name -> (label, whether the channels allow it, formula)
SPECTRA: dict[
    str,
    tuple[str, Callable[[Collection[str]], bool], Callable[[Mapping[str, Array]], Array]],
] = {
    "sample_trans": ("ln(i0/i1)", _has("i0", "i1"), lambda c: _log_ratio(c["i0"], c["i1"])),
    "ref_trans": ("ln(i1/i2)", _has("i1", "i2"), lambda c: _log_ratio(c["i1"], c["i2"])),
    "fy_norm": ("fy/i0", _has("fy", "i0"), lambda c: _ratio(c["fy"], c["i0"])),
    "sdd_roi1": ("Σ roi1/i0", _has_rois(1, False), _roi_sum(1, False)),
    "sdd_roi1_dtc": ("Σ roi1·DTF/i0", _has_rois(1, True), _roi_sum(1, True)),
    "sdd_roi2": ("Σ roi2/i0", _has_rois(2, False), _roi_sum(2, False)),
    "sdd_roi2_dtc": ("Σ roi2·DTF/i0", _has_rois(2, True), _roi_sum(2, True)),
}


def available(channel_names: list[str]) -> list[str]:
    """The derived spectra that can be computed from these channels."""
    names = set(channel_names)
    return [spectrum for spectrum, (_, allows, _) in SPECTRA.items() if allows(names)]


def compute(spectrum: str, channels: Mapping[str, Array]) -> Array:
    """One derived spectrum; NaN where it is undefined (e.g. log of a non-positive ratio)."""
    _, _, formula = SPECTRA[spectrum]
    y = np.asarray(formula(channels), dtype=np.float64)
    y[~np.isfinite(y)] = np.nan
    return y


def merge(curves: list[tuple[Array, Array]]) -> tuple[Array, Array]:
    """Average curves on a common grid: the first curve's x within the range all curves cover.

    Each curve is sorted by x and linearly interpolated; undefined points (NaN) are dropped
    before interpolating.
    """
    prepared = []
    for x, y in curves:
        order = np.argsort(x, kind="stable")
        x, y = x[order], y[order]
        valid = np.isfinite(x) & np.isfinite(y)
        if valid.sum() < 2:
            continue
        prepared.append((x[valid], y[valid]))
    if not prepared:
        return np.array([]), np.array([])
    low = max(x[0] for x, _ in prepared)
    high = min(x[-1] for x, _ in prepared)
    grid = prepared[0][0]
    grid = grid[(grid >= low) & (grid <= high)]
    stacked = np.vstack([np.interp(grid, x, y) for x, y in prepared])
    return grid, stacked.mean(axis=0)


def to_list(values: Array) -> list[float | None]:
    """JSON-safe values: NaN and infinity become null."""
    return [float(v) if np.isfinite(v) else None for v in values]


# The spectrum that matches each detection mode (§11.1); the viewer opens on it and the export
# processes it, dead-time corrected if the data allows.
_FOR_DETECTION = {
    "transmission": "sample_trans",
    "transmission_tfy": "fy_norm",
    "transmission_sdd": "sdd_roi1",
}


def default_spectrum(detection: str, channel_names: list[str]) -> str | None:
    names = available(channel_names)
    preferred = _FOR_DETECTION.get(detection)
    if preferred:
        for name in (preferred + DEAD_TIME_SUFFIX, preferred):
            if name in names:
                return name
    return names[0] if names else None
