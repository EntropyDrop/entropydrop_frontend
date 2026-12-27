// Only an explicit opt-in ships the generator outside the dev server.
const setting = import.meta.env.VITE_PET_PHOTO_ENABLED
export const PET_PHOTO_ENABLED = setting === undefined ? import.meta.env.DEV : setting === 'true'
