// A versioned allowlist for the API. No rendering code or sample user projects.
import * as dog from '@entropydrop/voxel-pet/dog'
import * as cat from '@entropydrop/voxel-pet/cat'

function shape(engine, sample) {
    const options = { preset: Object.keys(engine.PRESETS) }
    const colors = []
    for (const group of [...engine.SHAPE_OPTIONS, ...engine.COAT_OPTIONS]) {
        if (sample[group.key].startsWith('#')) colors.push(group.key)
        else options[group.key] = group.items.map(([id]) => id)
    }
    return { options, colors }
}
const dogs = shape(dog, dog.presetDog('corgi'))
const cats = shape(cat, cat.presetCat('orange-tabby'))
const grids = Object.fromEntries(dogs.options.muzzle.map(muzzle => [
    muzzle, Object.fromEntries(['face','bib','shoeR','shoeL','snout','lips'].map(key => [key, dog.gridSize({ muzzle }, key)])),
]))
console.log(JSON.stringify({
    dog: { ...dogs, grids, marks: Object.keys(dog.MARK_REGIONS), pixels: '.' + Object.keys(dog.MARK_SWATCHES).join('') },
    cat: cats,
}, null, 2))
