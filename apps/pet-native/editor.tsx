import './editor.css'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { addCollection } from '@iconify/react'
import icons from '../../src/icons/pixelarticons'
import { PetWorkshop } from '../../src/pages/PetWorkshop'
import { connect } from './bridge'
import en from '../../src/constants/locales/pet/en'
import hans from '../../src/constants/locales/pet/zh-hans'
import hant from '../../src/constants/locales/pet/zh-hant'
import de from '../../src/constants/locales/pet/de'
import es from '../../src/constants/locales/pet/es'
import fr from '../../src/constants/locales/pet/fr'
import ja from '../../src/constants/locales/pet/ja'
import ko from '../../src/constants/locales/pet/ko'
import ru from '../../src/constants/locales/pet/ru'

const languages = {
    en: [en, 'Saved', 'Save cancelled'],
    'zh-hans': [hans, '已保存', '已取消保存'],
    'zh-hant': [hant, '已儲存', '已取消儲存'],
    de: [de, 'Gespeichert', 'Abgebrochen'],
    es: [es, 'Guardado', 'Cancelado'],
    fr: [fr, 'Enregistré', 'Annulé'],
    ja: [ja, '保存しました', '保存をキャンセルしました'],
    ko: [ko, '저장됨', '저장 취소됨'],
    ru: [ru, 'Сохранено', 'Сохранение отменено'],
} as const
const tag = navigator.language.toLowerCase()
const key = tag.startsWith('zh') ? (/-tw|-hk|-mo|-hant/.test(tag) ? 'zh-hant' : 'zh-hans') : tag.split('-')[0]
const [pet, saved, cancelled] = languages[key as keyof typeof languages] ?? languages.en
document.documentElement.lang = Object.hasOwn(languages, key) ? key : 'en'
document.title = pet.title
addCollection(icons)
const root = createRoot(document.getElementById('root')!)
connect((host, epoch) => {
    root.render(
        <MemoryRouter key={epoch} initialEntries={['/pet/' + (host?.initial.species ?? 'dog')]}>
            <PetWorkshop current={{ pet, fontClass: '' }} host={host} />
        </MemoryRouter>
    )
}, [saved, cancelled]).catch(() => {
    root.render(<p role="alert">{pet.files.storageFailed}</p>)
})
