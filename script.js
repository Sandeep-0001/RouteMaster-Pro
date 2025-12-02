let map;
let deliveryPoints = [];
let markers = [];
let routes = [];
let isOptimizing = false;
const colors = [
    '#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6',
    '#EC4899', '#14B8A6', '#F97316', '#6366F1', '#D946EF'
];

function initMap() {
    // Initialize map with better defaults
    map = L.map('map', {
        center: [27.1767, 78.0081],
        zoom: 13,
        zoomControl: false,
        attributionControl: false
    });

    // Add OpenStreetMap tiles with a nice style
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom: 19,
    }).addTo(map);

    // Add custom zoom control
    L.control.zoom({
        position: 'bottomright'
    }).addTo(map);

    // Add scale control
    L.control.scale({
        imperial: false,
        metric: true,
        position: 'bottomleft'
    }).addTo(map);

    // Add click handler for adding delivery points
    map.on('click', (e) => {
        if (isOptimizing) return;
        
        const { lat, lng } = e.latlng;
        const point = { 
            lat: parseFloat(lat.toFixed(6)), 
            lng: parseFloat(lng.toFixed(6)),
            id: Date.now() + Math.random().toString(36).substr(2, 9)
        };
        
        deliveryPoints.push(point);
        
        const marker = L.marker([lat, lng], {
            icon: L.divIcon({
                className: 'delivery-marker',
                html: `<div class="bg-blue-500 text-white rounded-full w-8 h-8 flex items-center justify-center font-medium shadow-lg">${deliveryPoints.length}</div>`,
                iconSize: [32, 32],
                iconAnchor: [16, 32],
                popupAnchor: [0, -32]
            })
        }).addTo(map);
        
        marker.bindPopup(`
            <div class="marker-popup">
                <h3>Delivery Point #${deliveryPoints.length}</h3>
                <p><i class="fas fa-map-marker-alt text-blue-500 mr-1"></i> ${point.lat.toFixed(6)}, ${point.lng.toFixed(6)}</p>
                <button onclick="removePoint('${point.id}')" class="mt-2 text-xs bg-red-100 text-red-600 hover:bg-red-200 px-2 py-1 rounded">
                    <i class="fas fa-trash-alt mr-1"></i> Remove
                </button>
            </div>
        `).openPopup();
        
        markers.push({ id: point.id, marker });
        updatePointCounter();
    });
    
    // Add geolocation control
    const geolocation = L.control.locate({
        position: 'topleft',
        strings: {
            title: 'Show my location'
        },
        locateOptions: {
            maxZoom: 16,
            enableHighAccuracy: true
        }
    }).addTo(map);
    
    // Try to locate user on load
    geolocation.start();
}

// Handle optimize button click
document.getElementById('optimizeBtn').addEventListener('click', async () => {
    if (isOptimizing) return;
    
    const k = parseInt(document.getElementById('clusterCount').value);
    
    if (!k || k <= 0) {
        showNotification('Please enter a valid number of clusters', 'warning');
        return;
    }
    
    if (deliveryPoints.length < k) {
        showNotification(`You need at least ${k} points to create ${k} clusters`, 'warning');
        return;
    }
    
    // Show loading state
    const optimizeBtn = document.getElementById('optimizeBtn');
    const originalBtnText = optimizeBtn.innerHTML;
    optimizeBtn.disabled = true;
    optimizeBtn.innerHTML = '<span class="spinner"></span> Optimizing...';
    isOptimizing = true;
    
    try {
        await optimizeDeliveryPath(k);
        showNotification(`Successfully optimized ${deliveryPoints.length} points into ${k} routes`, 'success');
    } catch (error) {
        console.error('Optimization error:', error);
        showNotification('An error occurred during optimization', 'error');
    } finally {
        optimizeBtn.disabled = false;
        optimizeBtn.innerHTML = originalBtnText;
        isOptimizing = false;
    }
});

// Handle clear button click
document.getElementById('clearBtn').addEventListener('click', () => {
    if (isOptimizing) return;
    
    if (deliveryPoints.length === 0) {
        showNotification('No points to clear', 'info');
        return;
    }
    
    if (!confirm('Are you sure you want to clear all points and routes?')) {
        return;
    }
    
    // Clear all markers and routes
    markers.forEach(({ marker }) => map.removeLayer(marker));
    markers = [];
    deliveryPoints = [];
    routes = [];
    
    // Clear map layers
    map.eachLayer(layer => {
        if (layer instanceof L.Marker || layer instanceof L.Polyline || layer instanceof L.Routing.Control) {
            map.removeLayer(layer);
        }
    });
    
    // Reset UI
    updatePointCounter();
    updateClusterInfo([]);
    
    showNotification('All points and routes have been cleared', 'success');
});

function getRandomCentroids(k, points) {
    const centroids = [];
    for (let i = 0; i < k; i++) {
        const randomIndex = Math.floor(Math.random() * points.length);
        centroids.push(points[randomIndex]);
    }
    return centroids;
}

function assignPointsToCentroids(points, centroids) {
    return points.map(point => {
        let closestCentroidIndex = 0;
        let minDistance = Number.MAX_VALUE;
        centroids.forEach((centroid, index) => {
            const distance = getDistance(point, centroid);
            if (distance < minDistance) {
                minDistance = distance;
                closestCentroidIndex = index;
            }
        });
        return { ...point, centroidIndex: closestCentroidIndex };
    });
}

function getDistance(point1, point2) {
    return Math.sqrt(Math.pow(point1.lat - point2.lat, 2) + Math.pow(point1.lng - point2.lng, 2));
}

function recomputeCentroids(assignments, k) {
    const newCentroids = Array(k).fill(null).map(() => ({ lat: 0, lng: 0, count: 0 }));
    assignments.forEach(({ lat, lng, centroidIndex }) => {
        newCentroids[centroidIndex].lat += lat;
        newCentroids[centroidIndex].lng += lng;
        newCentroids[centroidIndex].count += 1;
    });
    return newCentroids.map(({ lat, lng, count }) => ({
        lat: lat / count,
        lng: lng / count
    }));
}

function kMeansClustering(points, k) {
    let centroids = getRandomCentroids(k, points);
    let assignments;
    for (let i = 0; i < 10; i++) { 
        assignments = assignPointsToCentroids(points, centroids);
        centroids = recomputeCentroids(assignments, k);
    }
    return assignments;
}

async function optimizeDeliveryPath(k) {
    // Clear existing routes and markers
    clearRoutes();
    
    // Run k-means clustering
    const clusters = kMeansClustering(deliveryPoints, k);
    
    // Group points by cluster
    const clustersByIndex = {};
    clusters.forEach(point => {
        if (!clustersByIndex[point.centroidIndex]) {
            clustersByIndex[point.centroidIndex] = [];
        }
        clustersByIndex[point.centroidIndex].push(point);
    });
    
    // Process each cluster
    for (let i = 0; i < k; i++) {
        const clusterPoints = clustersByIndex[i] || [];
        if (clusterPoints.length === 0) continue;
        
        // Calculate centroid
        const centroid = clusterPoints.reduce((acc, point) => ({
            lat: acc.lat + point.lat / clusterPoints.length,
            lng: acc.lng + point.lng / clusterPoints.length
        }), { lat: 0, lng: 0 });
        
        // Add cluster center marker
        const color = colors[i % colors.length];
        const clusterMarker = L.marker([centroid.lat, centroid.lng], {
            icon: L.divIcon({
                className: 'cluster-marker',
                html: `<div class="flex items-center justify-center w-10 h-10 rounded-full text-white font-bold shadow-lg" style="background-color: ${color};">
                    ${clusterPoints.length}
                </div>`,
                iconSize: [40, 40],
                iconAnchor: [20, 40],
                popupAnchor: [0, -40]
            })
        }).addTo(map);
        
        // Add popup with cluster info
        const popupContent = `
            <div class="cluster-popup">
                <h3 class="font-bold text-lg mb-1">Route #${i + 1}</h3>
                <p class="text-sm text-gray-600">
                    <i class="fas fa-map-marker-alt mr-1"></i> ${clusterPoints.length} delivery points
                </p>
                <div class="mt-2 pt-2 border-t border-gray-200">
                    <p class="text-xs text-gray-500">Click to view details</p>
                </div>
            </div>
        `;
        
        clusterMarker.bindPopup(popupContent);
        
        // Solve TSP for this cluster
        const optimizedPath = solveTSP(clusterPoints);
        
        if (optimizedPath.length > 1) {
            // Add route to map
            const route = L.Routing.control({
                waypoints: optimizedPath.map(point => L.latLng(point.lat, point.lng)),
                createMarker: () => null,
                lineOptions: {
                    styles: [{ 
                        color: color,
                        weight: 4,
                        opacity: 0.8,
                        dashArray: '5, 5'
                    }]
                },
                addWaypoints: false,
                draggableWaypoints: false,
                fitSelectedRoutes: false,
                show: false
            }).addTo(map);
            
            routes.push(route);
            
            // Add markers for each point in the route
            optimizedPath.forEach((point, idx) => {
                const marker = L.marker([point.lat, point.lng], {
                    icon: L.divIcon({
                        className: 'route-point-marker',
                        html: `<div class="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold text-white" 
                              style="background-color: ${color}; border: 2px solid white; box-shadow: 0 0 0 2px ${color};">
                            ${idx + 1}
                        </div>`,
                        iconSize: [24, 24],
                        iconAnchor: [12, 12]
                    })
                }).addTo(map);
                
                marker.bindPopup(`
                    <div class="marker-popup">
                        <h3 class="font-medium">Stop #${idx + 1}</h3>
                        <p class="text-sm text-gray-600">${point.lat.toFixed(6)}, ${point.lng.toFixed(6)}</p>
                        ${point.address ? `<p class="text-sm mt-1"><i class="fas fa-home mr-1"></i> ${point.address}</p>` : ''}
                    </div>
                `);
            });
        }
    }
    
    // Update cluster info panel
    updateClusterInfo(clusters);
    
    // Collect all waypoints from all routes
    const allWaypoints = [];
    routes.forEach(route => {
        const waypoints = route.getWaypoints();
        if (waypoints && waypoints.length > 0) {
            allWaypoints.push(...waypoints.map(wp => [wp.latLng.lat, wp.latLng.lng]));
        }
    });
    
    // Also include original delivery points in case routes haven't been drawn yet
    deliveryPoints.forEach(point => {
        allWaypoints.push([point.lat, point.lng]);
    });
    
    // Fit map to show all waypoints
    if (allWaypoints.length > 0) {
        const bounds = L.latLngBounds(allWaypoints);
        map.fitBounds(bounds.pad(0.1));
    }
    
    return clusters;
}

function solveTSP(points) {
    const n = points.length;
    if (n <= 1) return points;

    const visited = new Array(n).fill(false);
    const result = [points[0]];
    visited[0] = true;

    let current = points[0];

    for (let i = 1; i < n; i++) {
        let nextIndex = -1;
        let minDist = Infinity;

        for (let j = 0; j < n; j++) {
            if (!visited[j]) {
                const dist = getDistance(current, points[j]);
                if (dist < minDist) {
                    minDist = dist;
                    nextIndex = j;
                }
            }
        }

        if (nextIndex !== -1) {
            visited[nextIndex] = true;
            current = points[nextIndex];
            result.push(current);
        }
    }

    return result;
}

function updateClusterInfo(clusters) {
    const clusterInfoDiv = document.getElementById('clusterInfoContent');
    if (!clusterInfoDiv) return;
    
    if (clusters.length === 0) {
        clusterInfoDiv.innerHTML = `
            <div class="flex items-center text-gray-500">
                <i class="fas fa-info-circle text-blue-500 mr-2"></i>
                <span>Add delivery points and optimize to see route information</span>
            </div>
        `;
        return;
    }
    
    // Group points by cluster
    const clustersByIndex = {};
    clusters.forEach(point => {
        if (!clustersByIndex[point.centroidIndex]) {
            clustersByIndex[point.centroidIndex] = [];
        }
        clustersByIndex[point.centroidIndex].push(point);
    });
    
    // Generate cluster info HTML
    let html = `
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
    `;
    
    Object.entries(clustersByIndex).forEach(([index, points]) => {
        const color = colors[index % colors.length];
        const totalDistance = calculateRouteDistance(points);
        
        html += `
            <div class="bg-white rounded-lg border border-gray-200 overflow-hidden shadow-sm hover:shadow-md transition-shadow">
                <div class="p-4">
                    <div class="flex items-center justify-between mb-3">
                        <h4 class="font-semibold flex items-center">
                            <span class="w-3 h-3 rounded-full mr-2" style="background-color: ${color};"></span>
                            Route #${parseInt(index) + 1}
                        </h4>
                        <span class="px-2 py-1 text-xs font-medium rounded-full" 
                              style="background-color: ${color}20; color: ${color};">
                            ${points.length} ${points.length === 1 ? 'stop' : 'stops'}
                        </span>
                    </div>
                    <div class="space-y-2 text-sm">
                        <div class="flex justify-between text-gray-600">
                            <span><i class="fas fa-route mr-1"></i> Distance:</span>
                            <span class="font-medium">${totalDistance.toFixed(2)} km</span>
                        </div>
                        <div class="flex justify-between text-gray-600">
                            <span><i class="fas fa-clock mr-1"></i> Est. time:</span>
                            <span class="font-medium">${Math.round(totalDistance * 2.5)} min</span>
                        </div>
                    </div>
                    <button onclick="zoomToRoute(${index})" 
                            class="mt-3 w-full text-center text-sm text-blue-600 hover:text-blue-800 font-medium">
                        <i class="fas fa-search-location mr-1"></i> View on map
                    </button>
                </div>
            </div>
        `;
    });
    
    html += `</div>`;
    
    // Add summary
    const totalStops = Object.values(clustersByIndex).reduce((sum, points) => sum + points.length, 0);
    const totalDistance = Object.values(clustersByIndex).reduce((sum, points) => sum + calculateRouteDistance(points), 0);
    
    const summary = `
        <div class="mt-6 p-4 bg-blue-50 rounded-lg">
            <h4 class="font-semibold text-blue-800 mb-2">Summary</h4>
            <div class="grid grid-cols-2 gap-4">
                <div class="bg-white p-3 rounded-lg shadow-sm">
                    <div class="text-2xl font-bold text-blue-600">${totalStops}</div>
                    <div class="text-xs text-gray-500 uppercase tracking-wider">Total Stops</div>
                </div>
                <div class="bg-white p-3 rounded-lg shadow-sm">
                    <div class="text-2xl font-bold text-blue-600">${totalDistance.toFixed(1)} km</div>
                    <div class="text-xs text-gray-500 uppercase tracking-wider">Total Distance</div>
                </div>
            </div>
        </div>
    `;
    
    clusterInfoDiv.innerHTML = html + summary;
    
    // Add animation to the first cluster info card
    const firstCard = clusterInfoDiv.querySelector('.bg-white');
    if (firstCard) {
        firstCard.classList.add('animate-fadeIn');
    }
}

// Helper function to calculate route distance
function calculateRouteDistance(points) {
    if (points.length < 2) return 0;
    
    let distance = 0;
    for (let i = 1; i < points.length; i++) {
        distance += getDistance(points[i-1], points[i]);
    }
    
    // Convert to kilometers (approximate)
    return distance * 111; // 1 degree ≈ 111 km
}

// Helper function to clear all routes
function clearRoutes() {
    routes.forEach(route => map.removeControl(route));
    routes = [];
}

// Helper function to remove a point
function removePoint(pointId) {
    if (isOptimizing) return;
    
    const pointIndex = deliveryPoints.findIndex(p => p.id === pointId);
    if (pointIndex === -1) return;
    
    // Remove marker from map
    const markerIndex = markers.findIndex(m => m.id === pointId);
    if (markerIndex !== -1) {
        map.removeLayer(markers[markerIndex].marker);
        markers.splice(markerIndex, 1);
    }
    
    // Remove point from array
    deliveryPoints.splice(pointIndex, 1);
    
    // Update point numbers on markers
    updatePointNumbers();
    updatePointCounter();
    
    showNotification('Delivery point removed', 'info');
}

// Helper function to update point numbers on markers
function updatePointNumbers() {
    markers.forEach((marker, index) => {
        const newHtml = `<div class="bg-blue-500 text-white rounded-full w-8 h-8 flex items-center justify-center font-medium shadow-lg">${index + 1}</div>`;
        marker.marker.setIcon(L.divIcon({
            className: 'delivery-marker',
            html: newHtml,
            iconSize: [32, 32],
            iconAnchor: [16, 32],
            popupAnchor: [0, -32]
        }));
    });
}

// Helper function to update the point counter
function updatePointCounter() {
    const counter = document.getElementById('pointCounter');
    if (counter) {
        counter.textContent = deliveryPoints.length;
        counter.className = `ml-2 px-2 py-1 rounded-full text-xs font-medium ${
            deliveryPoints.length > 0 ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-500'
        }`;
    }
}

// Helper function to show notifications
function showNotification(message, type = 'info') {
    const notification = document.createElement('div');
    notification.className = `fixed bottom-6 right-6 px-6 py-3 rounded-lg shadow-lg text-white font-medium flex items-center ${
        type === 'error' ? 'bg-red-500' :
        type === 'success' ? 'bg-green-500' :
        type === 'warning' ? 'bg-yellow-500' : 'bg-blue-500'
    } animate-fadeIn`;
    
    notification.innerHTML = `
        <i class="fas ${
            type === 'error' ? 'fa-exclamation-circle' :
            type === 'success' ? 'fa-check-circle' :
            type === 'warning' ? 'fa-exclamation-triangle' : 'fa-info-circle'
        } mr-2"></i>
        ${message}
    `;
    
    document.body.appendChild(notification);
    
    // Auto-remove after 5 seconds
    setTimeout(() => {
        notification.classList.remove('animate-fadeIn');
        notification.classList.add('animate-fadeOut');
        setTimeout(() => notification.remove(), 300);
    }, 5000);
}

// Helper function to zoom to a specific route
function zoomToRoute(routeIndex) {
    const route = routes[routeIndex];
    if (!route) return;
    
    const bounds = L.latLngBounds(
        route.getWaypoints().map(wp => [wp.latLng.lat, wp.latLng.lng])
    );
    
    if (!bounds.isValid()) return;
    
    map.fitBounds(bounds.pad(0.2));
    
    // Highlight the route
    routes.forEach((r, idx) => {
        const color = colors[idx % colors.length];
        const weight = idx === routeIndex ? 5 : 3;
        const opacity = idx === routeIndex ? 1 : 0.5;
        
        r.getPlan().setWaypoints(route.getWaypoints());
        r.getPlan().fire('waypointschanged');
        
        if (r._line) {
            r._line.setStyle({
                weight,
                opacity,
                color: color
            });
        }
    });
}

// Initialize the application
window.onload = () => {
    initMap();
    
    // Add point counter to the UI
    const optimizeBtn = document.getElementById('optimizeBtn');
    if (optimizeBtn && !document.getElementById('pointCounter')) {
        const counter = document.createElement('span');
        counter.id = 'pointCounter';
        counter.className = 'ml-2 px-2 py-1 rounded-full text-xs font-medium bg-gray-100 text-gray-500';
        counter.textContent = '0';
        optimizeBtn.parentNode.insertBefore(counter, optimizeBtn.nextSibling);
    }
    
    // Add keyboard shortcuts
    document.addEventListener('keydown', (e) => {
        // Clear all with Escape key
        if (e.key === 'Escape') {
            document.getElementById('clearBtn').click();
        }
        // Focus on input with / key
        if (e.key === '/' && e.target.tagName !== 'INPUT') {
            e.preventDefault();
            const input = document.getElementById('clusterCount');
            if (input) input.focus();
        }
    });
    
    // Add animation for the first load
    const header = document.querySelector('header');
    if (header) {
        header.style.opacity = '0';
        header.style.transform = 'translateY(-10px)';
        setTimeout(() => {
            header.style.transition = 'opacity 0.5s ease, transform 0.5s ease';
            header.style.opacity = '1';
            header.style.transform = 'translateY(0)';
        }, 100);
    }
};
