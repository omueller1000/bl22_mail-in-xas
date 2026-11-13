"""Derived spectra, merging and XDI export (requirements §11.3, §11.5); no database needed."""

import io
import math
import zipfile
from datetime import UTC, datetime

import numpy as np

from app.data import export, spectra
from app.processing.parameters import DEFAULTS


def test_available_spectra_depend_on_channels() -> None:
    assert spectra.available(["energy", "i0", "i1", "i2", "fy"]) == [
        "sample_trans",
        "ref_trans",
        "fy_norm",
    ]
    assert spectra.available(["energy", "i0", "roi1_1", "roi1_2"]) == ["sdd_roi1"]
    assert spectra.available(["energy", "roi1_1"]) == []  # no i0


def test_dead_time_corrected_spectra_need_every_elements_dtf() -> None:
    sdd = ["energy", "i0", "roi1_1", "roi1_2", "roi2_1", "DTF_1"]
    assert spectra.available(sdd) == ["sdd_roi1", "sdd_roi2", "sdd_roi2_dtc"]  # no DTF_2
    assert spectra.available([*sdd, "DTF_2"]) == [
        "sdd_roi1",
        "sdd_roi1_dtc",
        "sdd_roi2",
        "sdd_roi2_dtc",
    ]


def test_default_spectrum_prefers_dead_time_corrected() -> None:
    assert spectra.default_spectrum("transmission_sdd", ["i0", "roi1_1"]) == "sdd_roi1"
    assert spectra.default_spectrum("transmission_sdd", ["i0", "roi1_1", "DTF_1"]) == "sdd_roi1_dtc"
    assert spectra.default_spectrum("transmission", ["i0", "i1", "roi1_1"]) == "sample_trans"
    assert spectra.default_spectrum("transmission", ["i0", "roi1_1"]) == "sdd_roi1"


def test_compute_spectra() -> None:
    c = {
        "i0": np.array([2.0, 4.0]),
        "i1": np.array([1.0, 0.0]),
        "roi1_1": np.array([1.0, 1.0]),
        "roi1_2": np.array([3.0, 1.0]),
        "DTF_1": np.array([1.0, 2.0]),
        "DTF_2": np.array([2.0, 1.0]),
    }
    trans = spectra.compute("sample_trans", c)
    assert math.isclose(trans[0], math.log(2))
    assert math.isnan(trans[1])  # i1 = 0
    assert list(spectra.compute("sdd_roi1", c)) == [2.0, 0.5]
    # (1·1 + 3·2) / 2 and (1·2 + 1·1) / 4
    assert list(spectra.compute("sdd_roi1_dtc", c)) == [3.5, 0.75]
    assert spectra.to_list(trans)[1] is None


def test_merge_averages_on_the_common_range() -> None:
    a = (np.array([0.0, 1.0, 2.0, 3.0]), np.array([0.0, 1.0, 2.0, 3.0]))
    b = (np.array([3.5, 2.5, 1.5, 0.5]), np.array([5.5, 4.5, 3.5, 2.5]))  # descending x
    x, y = spectra.merge([a, b])
    assert list(x) == [1.0, 2.0, 3.0]  # first curve's grid within [0.5, 3.0]
    assert list(y) == [2.0, 3.0, 4.0]


SWEEP = {
    "frame": "AAAA-AABC",
    "position": "Left-G",
    "number": 7,
    "batch_no": 1,
    "sweep_no": 2,
    "measured": {
        "technique": "exafs",
        "element": "V",
        "edge": "K",
        "detection": "transmission",
        "beam": "unfocused",
    },
    "metadata": {"lattice_spacing": 1.92, "encoder": {"offset": 25.3}, "note": "a\nb"},
    "channels": [
        {"name": "energy", "unit": "eV", "values": [5400.0, 5401.0]},
        {"name": "i0", "unit": "counts", "values": [1.0, 2.0]},
    ],
    "uploaded_at": datetime(2026, 10, 1, tzinfo=UTC),
}


def test_file_and_folder_names() -> None:
    assert export.file_stem(SWEEP) == "AAAA-AABC_7_Left-G_V_K_EXAFS_1_002"
    assert export.folder_name("Left-G", "V2O5 / batch #3") == "Left-G_V2O5_batch_3"
    assert export.folder_name("Left-A", "///") == "Left-A_sample"


def test_raw_xdi() -> None:
    lines = export.raw_xdi(SWEEP, "V2O5").splitlines()
    assert lines[0].startswith("# XDI/1.0 ")
    assert "# Column.1: energy eV" in lines
    assert "# Element.symbol: V" in lines
    assert "# Mono.d_spacing: 1.92" in lines
    assert "# Metadata.encoder_offset: 25.3" in lines
    assert "# Metadata.note: a b" in lines  # kept on one line
    assert lines[-3:] == ["# energy  i0", "5400  1", "5401  2"]


def test_zip_of_a_sweep_that_cannot_be_processed() -> None:
    archive = export.FrameZip(DEFAULTS)
    archive.add_sweep(SWEEP, "V2O5")  # two points and no i1: raw data only
    names = zipfile.ZipFile(io.BytesIO(archive.close())).namelist()
    assert names == ["Left-G_V2O5/AAAA-AABC_7_Left-G_V_K_EXAFS_1_002.xdi"]
