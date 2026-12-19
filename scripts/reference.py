import argparse
import csv
import hashlib
import gzip
import io
import json
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import urlopen
from zipfile import ZipFile

import numpy as np
from scipy.stats import circmean, circstd

parser = argparse.ArgumentParser()
parser.add_argument('--cache', type=Path, default=Path('/tmp/wind-reference'))
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
output = root / 'tests' / 'fixtures'
output.mkdir(parents=True, exist_ok=True)
args.cache.mkdir(parents=True, exist_ok=True)
base = 'https://opendata.dwd.de/climate_environment/CDC/observations_germany/climate/10_minutes/wind/'
metadata = {'dataset': 'DWD 10-minute wind observations for Germany, v24.03', 'description': base + 'DESCRIPTION_obsgermany_climate_10min_wind_en.pdf', 'license': 'CC BY 4.0', 'licenseUrl': 'https://creativecommons.org/licenses/by/4.0/', 'credit': 'Deutscher Wetterdienst, Climate Data Center', 'fetchedUtc': datetime.now(timezone.utc).isoformat(), 'subset': ['2024-01-01T00:00:00Z', '2024-01-08T00:00:00Z'], 'changes': 'Subset of rows from 2024-01-01 to 2024-01-08 only. Original numeric fields and QN are unchanged. Line endings are normalized to LF.', 'fixtureEncoding': 'Gzipped CSV. fixtureSha256 hashes the decompressed CSV after LF normalization.', 'interpretation': 'Reported 10-minute means stamped at the end of each window in UTC.', 'stations': [], 'numpy': np.__version__}
all_angles = []
for station, name in [('01048', 'Dresden-Klotzsche'), ('02014', 'Hannover')]:
    url = base + f'historical/10minutenwerte_wind_{station}_20200101_20251231_hist.zip'
    path = args.cache / f'dwd-{station}.zip'
    if not path.exists():
        path.write_bytes(urlopen(url, timeout=45).read())
    raw = path.read_bytes()
    with ZipFile(io.BytesIO(raw)) as archive:
        member = next(n for n in archive.namelist() if n.startswith('produkt_'))
        lines = archive.read(member).decode('ascii').splitlines()
    subset = [line for line in lines[1:] if '202401010000' <= line.split(';')[1].strip() < '202401080000']
    text = '\n'.join([lines[0], *subset]) + '\n'
    (output / f'dwd-{station}.csv.gz').write_bytes(gzip.compress(text.encode(), compresslevel=9, mtime=0))
    parsed = list(csv.DictReader(io.StringIO(text), delimiter=';'))
    speeds = np.array([float(r['FF_10']) for r in parsed])
    angles = np.array([float(r['DD_10']) for r in parsed])
    good = (speeds >= .5) & (angles >= 0) & (angles <= 360)
    all_angles.extend(angles[good].tolist())
    metadata['stations'].append({'id': station, 'name': name, 'source': url, 'archiveSha256': hashlib.sha256(raw).hexdigest(), 'member': member, 'fixtureSha256': hashlib.sha256(text.encode()).hexdigest(), 'rows': len(subset), 'qualityLevels': sorted(set(int(r['  QN']) for r in parsed)), 'missingSpeed': int(np.sum(speeds < 0)), 'missingDirection': int(np.sum((angles < 0) | (angles > 360))), 'calm': int(np.sum((speeds >= 0) & (speeds < .5))), 'maximumReportedSpeed': float(speeds[speeds >= 0].max()), 'meanOfReportedSpeeds': float(speeds[speeds >= 0].mean())})

rng = np.random.default_rng(20261218)
oracle = []
for index in range(64):
    angles = rng.choice(all_angles, size=32, replace=True)
    weights = rng.integers(1, 21, size=len(angles))
    expanded = np.repeat(angles, weights)
    angle_rad = np.deg2rad(expanded)
    oracle.append({'angles': angles.tolist(), 'weights': weights.tolist(), 'meanDegrees': float(np.rad2deg(circmean(angle_rad))), 'sdDegrees': float(np.rad2deg(circstd(angle_rad)))})
(output / 'circular-oracle.json.gz').write_bytes(gzip.compress(json.dumps({'purpose': 'Synthetic numerical benchmarks using published DWD angle values and artificial duration weights.', 'generator': 'scripts/reference.py', 'seed': 20261218, 'scipy': __import__('scipy').__version__, 'cases': oracle}, separators=(',', ':')).encode(), compresslevel=9, mtime=0))
(output / 'dwd-provenance.json').write_text(json.dumps(metadata, indent=2) + '\n')
print(json.dumps(metadata['stations'], indent=2))
print('64 independent SciPy circular mean/SD benchmarks generated.')
