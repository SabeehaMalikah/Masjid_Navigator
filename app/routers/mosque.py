from fastapi import status, HTTPException, Depends, APIRouter
from sqlalchemy.orm import Session
from typing import List, Optional
from .. import models, schemas
from ..database import get_db


router = APIRouter(
    prefix= '/mosques',
    tags = ["Mosques"] # for fastapi docs
)

# get all mosques
@router.get("/", response_model=List[schemas.Mosque])
def get_mosques(db: Session = Depends(get_db), limit: int = 10, skip: int = 0, search: str = "", has_womens_section: Optional[bool] = None):
    query = (
            db.query(models.Mosque.name, models.Mosque.google_places_id, models.Mosque.address, models.Mosque.rating, models.Mosque.latitude, models.Mosque.longitude, models.Facilities.has_womens_section, models.Facilities.nlp_verified)
            .outerjoin(
                models.Facilities,
                models.Mosque.google_places_id == models.Facilities.google_places_id
            )
            .filter(models.Mosque.name.ilike(f"%{search}%"))
        )

    if has_womens_section is not None:
        query = query.filter(models.Facilities.has_womens_section == has_womens_section)

    return query.order_by(models.Mosque.id).limit(limit).offset(skip).all()

# get one mosque
@router.get("/{google_places_id}", response_model=schemas.Mosque)
def get_mosque(google_places_id : str, db: Session = Depends(get_db)):
    mosque = db.query(models.Mosque).filter(models.Mosque.google_places_id == google_places_id).first()

    if not mosque:
        raise HTTPException(status_code = status.HTTP_404_NOT_FOUND,
                            detail = f"mosque with gpid {google_places_id} was not found")
    return mosque