const PAGE_SIZE = document.querySelector(".dashboard-grid") ? 8 : 4;
let allMosques = [];
let visibleMosques = [];
let currentPage = 0;
let mapTools = null;
let userCoordinates = null;
let lastBoundsKey = "";
let activeFacilityFilters = new Set();
let mapMarkers = [];

const API_BASE_URL = "https://masjid-navigator.onrender.com"
const SUPABASE_STORAGE_URL = "https://xvbevigfvpfblnllnypu.supabase.co/storage/v1/object/public/mosque-photos";

async function fetchAllMosques() {
    const cached = sessionStorage.getItem("cachedMosques");
    if (cached) {
        return JSON.parse(cached);
    }

    const res = await fetch(`${API_BASE_URL}/mosques/?limit=1000`);
    if (!res.ok) {
        throw new Error(`HTTP error! Status: ${res.status}`);
    }

    const data = await res.json();
    sessionStorage.setItem("cachedMosques", JSON.stringify(data));
    return data;
}

function getFilteredMosques(mosques) {
    if (activeFacilityFilters.size === 0) return mosques;
    return mosques.filter((mosque) =>
        [...activeFacilityFilters].every((facilityKey) => {
            // Supports flat fields (mosque.has_womens_section) or nested (mosque.facilities?.has_womens_section)
            return Boolean(mosque[facilityKey] ?? mosque.facilities?.[facilityKey]);
        })
    );
}

function renderAllMapMarkers(mosques, mapTools) {
    if (!mapTools) return;
    const { innerMap, AdvancedMarkerElement } = mapTools;
    mapMarkers.forEach(m => m.map = null); 
    mapMarkers = [];
    const filteredMosques = getFilteredMosques(mosques);
    filteredMosques.forEach((mosque) => {
        if (mosque.latitude != null && mosque.longitude != null) {
            const mosquePin = document.createElement("img");
            mosquePin.src = "images/mosque_map_marker.png";
            mosquePin.alt = mosque.name;
            mosquePin.style.width = "32px";
            mosquePin.style.height = "32px";
            mosquePin.style.objectFit = "contain";

            const marker = new AdvancedMarkerElement({
                map: innerMap,
                position: { lat: mosque.latitude, lng: mosque.longitude },
                title: mosque.name,
                content: mosquePin,
            });

            mapMarkers.push(marker);
        }
    });
}

let lastMapViewKey = "";

function syncListWithMap(forceRefresh = false) {
    const filteredMosques = getFilteredMosques(allMosques);

    if (!mapTools || !mapTools.innerMap) {
        visibleMosques = [...filteredMosques];
    } else {
        const bounds = mapTools.innerMap.getBounds();
        const center = mapTools.innerMap.getCenter();
        const zoom = mapTools.innerMap.getZoom();
        if (!bounds || !center) return;

        // Only reset pagination if the user actually panned (center moved) or zoomed
        const viewKey = `${center.lat().toFixed(4)},${center.lng().toFixed(4)}|${zoom}`;
        if (!forceRefresh && viewKey === lastMapViewKey) return;
        lastMapViewKey = viewKey;

        visibleMosques = filteredMosques.filter((mosque) => {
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
        
        let womensBadge = `<button class="mosque-feature unverified">? Women's Section</button>`;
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
                    <a class="mosque-address-link" href="${directionsUrl}" target="_blank" rel="noopener noreferrer" aria-label="Get directions to ${mosque.name}">
                        ${mosque.address}
                    </a>
                </p>
            <div class="badge-group">
                    ${womensBadge}
                    <button class="mosque-feature">&#9733; ${mosque.rating}</button>
                    <button class="mosque-feature" type="button">&#128205; ${distanceLabel}</button>                </div>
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

function renderActiveFilterPills() {
    const pillsContainer = document.getElementById("active-filter-pills");
    if (!pillsContainer) return;

    pillsContainer.innerHTML = "";

    activeFacilityFilters.forEach((facilityKey) => {
        const checkbox = document.querySelector(
            `#filter-menu input[type="checkbox"][data-facility="${facilityKey}"]`
        );
        const label = checkbox?.dataset.label || facilityKey;
        const iconSrc = checkbox?.dataset.icon || "";

        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = "filter-pill";
        pill.setAttribute("aria-label", `Remove ${label} filter`);
        pill.innerHTML = `
            ${iconSrc ? `<img class="nav-icon" src="${iconSrc}" alt="">` : ""}
            <span class="pill-label">${label}</span>
            <span class="pill-remove" aria-hidden="true">&times;</span>
        `;

        // Clicking the pill removes the filter and unchecks the dropdown checkbox
        pill.addEventListener("click", () => {
            activeFacilityFilters.delete(facilityKey);
            if (checkbox) checkbox.checked = false;
            renderActiveFilterPills();
            renderAllMapMarkers(allMosques, mapTools);
            syncListWithMap(true);
        });

        pillsContainer.appendChild(pill);
    });
}

async function initApp() {
    try {
        // 1. Load mosques (from sessionStorage or API) and map immediately
        const [mosques, loadedMapTools] = await Promise.all([
            fetchAllMosques(),
            initMap(),
        ]);

        allMosques = mosques;
        mapTools = loadedMapTools;

        renderAllMapMarkers(allMosques, mapTools);

        if (mapTools && mapTools.innerMap) {
            mapTools.innerMap.addListener("idle", () => syncListWithMap(false));
        } else {
            visibleMosques = getFilteredMosques(allMosques);
            renderCurrentPage();
        }

        // 2. Fetch user location in the background so it doesn't delay initial render
        getUserLocation().then((coords) => {
            if (!coords) return;
            userCoordinates = coords;

            allMosques.sort((a, b) => {
                const distA = Number(calculateDistanceMiles(userCoordinates, a.latitude, a.longitude) ?? Infinity);
                const distB = Number(calculateDistanceMiles(userCoordinates, b.latitude, b.longitude) ?? Infinity);
                return distA - distB;
            });

            if (mapTools && mapTools.innerMap) {
                centerMapOnUser(userCoordinates, mapTools);
            } else {
                visibleMosques = getFilteredMosques(allMosques);
                renderCurrentPage();
            }
        });
    } catch (error) {
        console.error("Failed to initialize app:", error);
    }

    if (mapTools && mapTools.innerMap) {
        mapTools.innerMap.addListener("idle", () => syncListWithMap(false));
    } else {
        // On dashboard.html (no map), show all mosques paginated 4 at a time
        visibleMosques = getFilteredMosques(allMosques);
        renderCurrentPage();
    }

    const filterToggleBtn = document.getElementById("filter-toggle-btn");
    const filterMenu = document.getElementById("filter-menu");

    filterToggleBtn?.addEventListener("click", (event) => {
        event.stopPropagation();
        const isOpen = !filterMenu.hidden;
        filterMenu.hidden = isOpen;
        filterToggleBtn.setAttribute("aria-expanded", String(!isOpen));
    });

    // Close the filter menu if the user clicks anywhere outside it
    document.addEventListener("click", (event) => {
        if (
            filterMenu &&
            !filterMenu.hidden &&
            !filterMenu.contains(event.target) &&
            !filterToggleBtn.contains(event.target)
        ) {
            filterMenu.hidden = true;
            filterToggleBtn.setAttribute("aria-expanded", "false");
        }
    });

    document.querySelectorAll('#filter-menu input[type="checkbox"]').forEach((checkbox) => {
        checkbox.addEventListener("change", (e) => {
            const key = e.target.dataset.facility;
            if (e.target.checked) activeFacilityFilters.add(key);
            else activeFacilityFilters.delete(key);

            renderActiveFilterPills();
            renderAllMapMarkers(allMosques, mapTools);
            syncListWithMap(true);
        });
    });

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