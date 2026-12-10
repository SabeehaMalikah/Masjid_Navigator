const PAGE_SIZE = 4;
let allMosques = [];
let visibleMosques = [];
let currentPage = 0;
let mapTools = null;
let userCoordinates = null;
let lastBoundsKey = "";

const API_BASE_URL = "https://masjid-navigator.onrender.com"
const SUPABASE_STORAGE_URL = "https://xvbevigfvpfblnllnypu.supabase.co/storage/v1/object/public/mosque-photos";

async function fetchAllMosques() {
    const res = await fetch(`${API_BASE_URL}/mosques/?limit=1000`)
    if (!res.ok) {
        throw new Error(`HTTP error! Status: ${res.status}`);
    }

    return await res.json();
}

function renderAllMapMarkers(mosques, mapTools) {
    if (!mapTools) return;
    const { innerMap, AdvancedMarkerElement } = mapTools;

    mosques.forEach((mosque) => {
        if (mosque.latitude != null && mosque.longitude != null) {
            const mosquePin = document.createElement("img");
            mosquePin.src = "images/mosque_map_marker.png";
            mosquePin.alt = mosque.name;
            mosquePin.style.width = "32px";
            mosquePin.style.height = "32px";
            mosquePin.style.objectFit = "contain";

            new AdvancedMarkerElement({
                map: innerMap,
                position: { lat: mosque.latitude, lng: mosque.longitude },
                title: mosque.name,
                content: mosquePin
            });
        }
    });
}

function syncListWithMap() {
    if (!mapTools || !mapTools.innerMap) {
        // Fallback for dashboard.html (where there is no map)
        visibleMosques = [...allMosques];
    } else {
        const bounds = mapTools.innerMap.getBounds();
        if (!bounds) return;

        const boundsKey = bounds.toUrlValue();
        if (boundsKey === lastBoundsKey) return;
        lastBoundsKey = boundsKey;

        visibleMosques = allMosques.filter((mosque) => {
            if (mosque.latitude == null || mosque.longitude == null) return false;
            return bounds.contains({
                lat: Number(mosque.latitude),
                lng: Number(mosque.longitude),
            });
        });
    }

    currentPage = 0;
    renderCurrentPage();
}

function renderCurrentPage() {
    const start = currentPage * PAGE_SIZE;
    const pageMosques = visibleMosques.slice(start, start + PAGE_SIZE);

    populateMosqueCards(pageMosques, userCoordinates);

    const totalPages = Math.max(1, Math.ceil(visibleMosques.length / PAGE_SIZE));
    const prevBtn = document.getElementById("prev-btn");
    const nextBtn = document.getElementById("next-btn");
    const pageIndicator = document.getElementById("page-indicator");

    if (pageIndicator) {
        pageIndicator.textContent = `Page ${currentPage + 1} of ${totalPages} (${visibleMosques.length} in view)`;
    }
    if (prevBtn) prevBtn.disabled = currentPage === 0;
    if (nextBtn) nextBtn.disabled = start + PAGE_SIZE >= visibleMosques.length;
}

// Haversine Distance
function calculateDistanceMiles(userCoords, mosqueLat, mosqueLng) {
    if (!userCoords || mosqueLat == null || mosqueLng == null) return null;

    const toRadians = (deg) => (deg * Math.PI) / 180;
    const earthRadiusMiles = 3958.8; // Earth's radius in miles

    const dLat = toRadians(Number(mosqueLat) - userCoords.lat);
    const dLng = toRadians(Number(mosqueLng) - userCoords.lng);

    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRadians(userCoords.lat)) *
            Math.cos(toRadians(Number(mosqueLat))) *
            Math.sin(dLng / 2) ** 2;

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    const distance = earthRadiusMiles * c;

    return distance.toFixed(1); 
}

// function calculateDistanceMiles(userCoords, mosqueLat, mosqueLng) {
//     if (!userCoords || mosqueLat == null || mosqueLng == null) return null;

//     const pointA = new google.maps.LatLng(userCoords.lat, userCoords.lng);
//     const pointB = new google.maps.LatLng(Number(mosqueLat), Number(mosqueLng));
//     const distanceInMeters = google.maps.geometry.spherical.computeDistanceBetween(pointA, pointB)

//     return (distanceInMeters*0.000621371).toFixed(1); 
// }

function buildDirectionsUrl(userCoords, mosque) {
    const baseUrl = "https://www.google.com/maps/dir/?api=1";
    const params = new URLSearchParams();

    // 1. Set destination using the mosque's coordinates (or fallback to address/name)
    if (mosque.latitude != null && mosque.longitude != null) {
        params.set("destination", `${mosque.latitude},${mosque.longitude}`);
    } else if (mosque.address) {
        params.set("destination", mosque.address);
    }

    // 2. Include destination_place_id so Google Maps displays the exact mosque name & business pin
    if (mosque.google_places_id) {
        params.set("destination_place_id", mosque.google_places_id);
    }

    // 3. Set origin to the user's coordinates if granted
    if (userCoords) {
        params.set("origin", `${userCoords.lat},${userCoords.lng}`);
    }

    return `${baseUrl}&${params.toString()}`;
}

function getUserLocation() {
    return new Promise((resolve) => {
        if (navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
                (position) => {
                    const obj = {
                        lat: position.coords.latitude,
                        lng: position.coords.longitude,
                    }
                    resolve(obj);
                },
                (error) => {
                    console.warn("Location access denied or unavailable", error.message);
                    resolve(null);
                }
            );
        } else {
            console.log("Geolocation is not supported");
            resolve(null);
        }
    });
}

function populateMosqueCards(mosques, userCoordinates) {
    const container = document.getElementById("mosque-cards-container");
    if (!container) return;

    container.innerHTML = "";

    if (mosques.length === 0) {
            container.innerHTML = "<p>No masjids in this map area. Zoom out or drag the map to explore.</p>";
            return;
    }

    mosques.forEach((mosque) => {
        const card = document.createElement("div");
        card.classList.add("mosque-card");
        
        const imagePath = `${SUPABASE_STORAGE_URL}/${mosque.google_places_id}.jpg`;
        const distance = calculateDistanceMiles(userCoordinates, mosque.latitude, mosque.longitude);
        const distanceLabel = distance !== null ? `${distance} mi` : "Distance";
        const directionsUrl = buildDirectionsUrl(userCoordinates, mosque);
        
        let womensBadge = `<button class="mosque-feature verified">? Women's Section</button>`;
        if (mosque.has_womens_section === true) {
            womensBadge = `<button class="mosque-feature verified" type="button">&#10003; Women's Section</button>`;
        } else if (mosque.has_womens_section === false) {
            womensBadge = `<button class="mosque-feature" type="button">&#10007; No Women's Section</button>`;
        }
        
        card.innerHTML = `
            <img src="${imagePath}" alt="Photo of ${mosque.name}" onerror="this.onerror=null; this.src='images/mosque_silhoutte.png';">
            <div class="card-details">
                <h3>
                    ${mosque.name}
                </h3>
                <p>
                    ${mosque.address}
                </p>
            <div class="badge-group">
                    ${womensBadge}
                    <button class="mosque-feature">&#9733; ${mosque.rating}</button>
                    <a class="mosque-feature" href="${directionsUrl}" target="_blank" rel="noopener noreferrer" aria-label="Get directions to ${mosque.name}">
                        <button type="button" class="mosque-feature"> &#128205; ${distanceLabel} </button>
                    </a>
                </div>
            </div>
        `;

        container.appendChild(card);
    });
}

async function initMap() {
    const mapElement = document.querySelector("gmp-map");
    if (!mapElement) return null;

    const [{ AdvancedMarkerElement }] = await Promise.all([
        google.maps.importLibrary('marker'),
        google.maps.importLibrary('maps'),
        google.maps.importLibrary('geometry'),
    ]);

    const innerMap = mapElement.innerMap;
    innerMap.setOptions({
        mapTypeControl: false,
    });

    return { innerMap, AdvancedMarkerElement };
}

async function centerMapOnUser(userCoordinates, mapTools) {
    if (!userCoordinates || !mapTools || !mapTools.innerMap) return;
    const { innerMap } = mapTools;

    innerMap.panTo(userCoordinates);
    innerMap.setZoom(14);
}

async function handleLocationSearch(query) {
    const trimmed = query.trim();
    if (!trimmed) return;

    // 1. Check if the query matches a mosque name already loaded in allMosques
    const matchedMosque = allMosques.find(
        (m) =>
            m.name &&
            m.name.toLowerCase().includes(trimmed.toLowerCase()) &&
            m.latitude != null &&
            m.longitude != null
    );

    let targetCoords = null;

    if (matchedMosque) {
        targetCoords = {
            lat: Number(matchedMosque.latitude),
            lng: Number(matchedMosque.longitude),
        };
    } else {
        // 2. Free OpenStreetMap Nominatim lookup
        try {
            const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(trimmed + ", New York")}`;
            const res = await fetch(url, {
                headers: { "Accept-Language": "en" },
            });
            const results = await res.json();

            if (results && results.length > 0) {
                targetCoords = {
                    lat: parseFloat(results[0].lat),
                    lng: parseFloat(results[0].lon),
                };
            }
        } catch (error) {
            console.warn("Location search failed:", error);
        }
    }

    if (!targetCoords) {
        alert("Location not found. Try a neighborhood, ZIP code, address, or mosque name.");
        return;
    }

    userCoordinates = targetCoords;

    if (mapTools && mapTools.innerMap) {
        // index.html: pan map (the "idle" listener automatically refreshes the cards)
        mapTools.innerMap.panTo(targetCoords);
        mapTools.innerMap.setZoom(14);
    } else {
        // dashboard.html: sort mosques nearest-to-farthest from searched spot and render
        visibleMosques = [...allMosques].sort((a, b) => {
            const distA = Number(calculateDistanceMiles(userCoordinates, a.latitude, a.longitude) ?? Infinity);
            const distB = Number(calculateDistanceMiles(userCoordinates, b.latitude, b.longitude) ?? Infinity);
            return distA - distB;
        });
        currentPage = 0;
        renderCurrentPage();
    }
}

async function initApp() {
    try {
        const [mosques, loadedMapTools, loadedUserCoordinates] = await Promise.all([
            fetchAllMosques(),
            initMap(),
            getUserLocation()
        ]);

        allMosques = mosques;
        mapTools = loadedMapTools;
        userCoordinates = loadedUserCoordinates;

        // sort allMosques nearest-to-farthest once if user location is granted
        if (userCoordinates) {
            allMosques.sort((a, b) => {
                const distA = Number(calculateDistanceMiles(userCoordinates, a.latitude, a.longitude) ?? Infinity);
                const distB = Number(calculateDistanceMiles(userCoordinates, b.latitude, b.longitude) ?? Infinity);
                return distA - distB;
            });
        }
        // populateMosqueCards(mosques, userCoordinates);
        renderAllMapMarkers(mosques, mapTools);
        centerMapOnUser(userCoordinates, mapTools);
    } catch (error) {
        console.error("Failed to initialize app:", error);
    }

    if (mapTools && mapTools.innerMap) {
        mapTools.innerMap.addListener("idle", syncListWithMap);
    } else {
        // On dashboard.html (no map), show all mosques paginated 4 at a time
        visibleMosques = [...allMosques];
        renderCurrentPage();
    }

    document.getElementById("prev-btn")?.addEventListener("click", () => {
        if (currentPage > 0) {
            currentPage--;
            renderCurrentPage();
        }
    });

    document.getElementById("next-btn")?.addEventListener("click", () => {
        if ((currentPage + 1) * PAGE_SIZE < visibleMosques.length) {
            currentPage++;
            renderCurrentPage();
        }
    });

    const searchInput = document.getElementById("search-bar");
    if (searchInput) {
        searchInput.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                void handleLocationSearch(searchInput.value);
            }
        });
    }
}      

void initApp();