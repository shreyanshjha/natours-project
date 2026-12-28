export function displayMap(locations) {

    const token = document.getElementById('map')?.dataset.mapboxToken;
    if (!token || !token.startsWith('pk.')) return;
    mapboxgl.accessToken = token;

    var map = new mapboxgl.Map({
        container: 'map',
        style: 'mapbox://styles/shreyanshjha/cmjvgh02400nh01qq60w36pxl',
        scrollZoom: false,
        // center: [-118.113491, 34.111745],
        // zoom: 10
    });

    const bounds = new mapboxgl.LngLatBounds();

    locations.forEach(loc => {
        // Create marker
        const el = document.createElement('div');
        el.className = 'marker';

        // Add marker
        new mapboxgl.Marker({
            element: el,
            anchor: 'bottom'
        })
            .setLngLat(loc.coordinates)
            .addTo(map);

        // Add popup
        new mapboxgl.Popup({
            offset: 30
        }).setLngLat(loc.coordinates)
             .setText(`Day ${loc.day}: ${loc.description}`)
            .addTo(map);

        // Extend map bounds to include current location
        bounds.extend(loc.coordinates);
    });

    map.fitBounds(bounds, {
        padding: {
            top: 200,
            bottom: 150,
            left: 100,
            right: 100
        }
    });
}
