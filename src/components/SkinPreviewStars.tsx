// Generate one tile per page load. Painting and switching skins reuse the same sky.
function createStarfield() {
    const size = 448
    const count = (size / 32) ** 2 // Match the average density of the site's 32px dot grid.
    const coordinate = () => (2 + Math.random() * (size - 4)).toFixed(1)
    const stars = Array.from({ length: count }, () => {
        const radius = (0.65 + Math.random() * 0.9).toFixed(2)
        const opacity = (0.11 + Math.random() * 0.2).toFixed(2)
        return `<circle cx="${coordinate()}" cy="${coordinate()}" r="${radius}" opacity="${opacity}"/>`
    })
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" fill="white">${stars.join('')}</svg>`
    return {
        '--star-tile': `${size}px`,
        backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`,
    }
}

const starfield = createStarfield()

export function SkinPreviewStars() {
    return <div className="skin-preview-stars" aria-hidden="true" style={starfield} />
}
