"""Import named campus-area locations from OpenStreetMap (no API key).
Run from backend: python -m services.import_campus_catalog --preview
Then review and use --apply. Existing coordinates are preserved.
"""
import argparse
import json
from pathlib import Path
import requests
from sqlalchemy import select
from database import Base, engine, SessionLocal
from models import Building

QUERY = '''[out:json][timeout:90];(
 nwr["building"]["name"](39.944,-75.211,39.960,-75.177);
 nwr["leisure"]["name"](39.944,-75.211,39.960,-75.177);
 nwr["highway"="pedestrian"]["name"](39.944,-75.211,39.960,-75.177);
 nwr["amenity"~"university|library|college"]["name"](39.944,-75.211,39.960,-75.177);
);out center;'''

def candidates(data):
    rows = {}
    for e in data.get('elements', []):
        tags = e.get('tags', {})
        name = tags.get('name', '').strip()
        point = e.get('center', e)
        lat, lon = point.get('lat'), point.get('lon')
        if not name or len(name)>200 or not isinstance(lat, (float,int)) or not isinstance(lon,(float,int)):
            continue
        if not (39.944 <= lat <= 39.960 and -75.211 <= lon <= -75.177):
            continue
        address = ' '.join(filter(None, [tags.get('addr:housenumber'), tags.get('addr:street')]))
        rows.setdefault(name.casefold(), dict(name=name,address=(address or name)+', Philadelphia, PA',latitude=lat,longitude=lon))
    return sorted(rows.values(), key=lambda r:r['name'])

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--preview',action='store_true'); p.add_argument('--apply',action='store_true')
    p.add_argument('--catalog',type=Path,default=Path('campus-catalog.json'))
    p.add_argument('--refresh',action='store_true')
    args=p.parse_args()
    if args.refresh or not args.catalog.exists():
        response=requests.post('https://overpass.kumi.systems/api/interpreter',data={'data':QUERY},headers={'User-Agent':'DayMap-campus-student-project/1.0'},timeout=110)
        response.raise_for_status(); rows=candidates(response.json())
        if not rows: raise SystemExit('Empty catalog; database unchanged')
        args.catalog.write_text(json.dumps(rows,indent=2))
    rows=json.loads(args.catalog.read_text())
    if not args.apply:
        print(f'{len(rows)} candidate locations written to {args.catalog}. Review names and points; remove irrelevant locations before --apply.')
        return
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        existing={b.name.casefold() for b in db.scalars(select(Building))}
        count=0
        for row in rows:
            if row['name'].casefold() not in existing:
                db.add(Building(**row)); existing.add(row['name'].casefold()); count+=1
        db.commit()
    print(f'Added {count} locations. Existing buildings preserved. Source: OpenStreetMap contributors.')
if __name__=='__main__': main()
