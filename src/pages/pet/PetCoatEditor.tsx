import { useId, useState, type KeyboardEvent } from 'react'
import {
    gridSize, pigment, protectedCell,
    type DogConfig, type DogMarkingGridKey, type DogMarks,
} from '@entropydrop/voxel-pet/dog'
import { PAINT_CODES, clearDogCoatDetails, paintDogCell, type Brush, type PaintCode } from './dogCoat'
import { formatPetTemplate, type PetLocale } from './petLocaleHelpers'
import { PetColorInput } from './PetColorInput'

type Color = DogConfig['coat']
const AREAS = ['face', 'snout', 'lips', 'bib', 'shoeR', 'shoeL'] as const
const INITIAL_COLORS: Record<PaintCode, Color> = {
    1: '#fff5db', 2: '#412e28', 3: '#ce8244', 4: '#968f95',
}

interface PetCoatEditorProps {
    dog: DogConfig
    petT: PetLocale
    onChange: (dog: DogConfig) => void
    onPreview: (marks: DogMarks) => void
    onCommit: () => void
}

export function PetCoatEditor({ dog, petT, onChange, onPreview, onCommit }: PetCoatEditorProps) {
    const t = petT.paint
    const id = useId()
    const [area, setArea] = useState<DogMarkingGridKey>('face')
    const [brush, setBrush] = useState<Brush>('1')
    const [palette, setPalette] = useState(INITIAL_COLORS)
    const [focus, setFocus] = useState(0)
    const [w, h] = gridSize(dog, area)
    const custom = PAINT_CODES.find(code => code === brush)
    const current = pigment(dog, brush) ?? (custom ? palette[custom] : dog.coat)
    const cells = Array.from({ length: w * h }, (_, i) => {
        const x = i % w
        const y = Math.floor(i / w)
        const code = dog.markingMap?.[area]?.[y]?.[x] ?? '.'
        const fixed = protectedCell(dog, area, x, y)
        const color = pigment(dog, code)
        return { x, y, fixed, code, color }
    })
    const active = cells[focus] && !cells[focus].fixed ? focus : 0
    const canClear = Boolean(dog.markingMap || Object.keys(dog.marks ?? {}).some(key => key !== 'tag'))

    function changeColor(color: Color) {
        if (!custom) return
        // Unused swatches belong to the palette until the first stroke.
        setPalette(prev => ({ ...prev, [custom]: color }))
        if (pigment(dog, custom)) onPreview({ ...dog.marks, [`paint${custom}`]: color })
    }

    function move(event: KeyboardEvent<HTMLButtonElement>, x: number, y: number) {
        const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')
        const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')
        if (!(dx || dy)) return
        event.preventDefault()
        while (true) {
            x += dx
            y += dy
            if (x < 0 || y < 0 || x >= w || y >= h) return
            if (!cells[y * w + x].fixed) {
                const button = event.currentTarget.parentElement?.children[y * w + x]
                if (button instanceof HTMLButtonElement) button.focus()
                return
            }
        }
    }

    return (
        <details className="pet-paint">
            <summary>{t.title}</summary>
            <div className="pet-paint-editor">
                <div className="pet-paint-tools">
                    <select aria-label={t.area} className="pet-select" value={area} onChange={e => {
                        setArea(e.target.value as DogMarkingGridKey)
                        setFocus(0)
                    }}>
                        {AREAS.map(key => <option key={key} value={key}>{t.areas[key]}</option>)}
                    </select>
                    <select aria-label={t.brush} className="pet-select" value={brush} onChange={e => setBrush(e.target.value as Brush)}>
                        {PAINT_CODES.map(code => (
                            <option key={code} value={code}>{formatPetTemplate(t.color, { n: code })}</option>
                        ))}
                        <option value="C">{petT.dog.groups.coat}</option>
                        <option value="A">{petT.dog.groups.accent}</option>
                        <option value="T">{petT.dog.groups.trim}</option>
                        <option value=".">{t.erase}</option>
                    </select>
                    {custom ? (
                        <label className="pet-color-picker" title={t.brush}>
                            <span className="pet-swatch-chip" style={{ background: current }} />
                            <span className="pet-sr-only">{formatPetTemplate(t.color, { n: custom })}</span>
                            <PetColorInput id={`${id}-ink`} value={current} onPreview={changeColor} onCommit={onCommit} />
                        </label>
                    ) : <span className="pet-paint-sample" style={{ background: brush === '.' ? 'none' : current }} aria-hidden="true" />}
                </div>
                <div
                    role="group" aria-label={t.areas[area]} aria-describedby={`${id}-help`} className="pet-paint-grid"
                    style={{ gridTemplateColumns: `repeat(${w}, minmax(0, 2.5rem))` }}
                >
                    {cells.map(({ x, y, fixed, code, color }, index) => {
                        const value = fixed ? t.locked : color?.toUpperCase() ?? t.erase
                        const name = formatPetTemplate(t.cell, { x: x + 1, y: y + 1, value })
                        return <button
                            key={index} type="button" disabled={fixed} tabIndex={active === index ? 0 : -1}
                            title={name} aria-label={name} style={{ backgroundColor: fixed ? undefined : color }}
                            onFocus={() => setFocus(index)} onKeyDown={e => move(e, x, y)}
                            onClick={() => onChange(paintDogCell(dog, area, x, y, brush, current))}
                        >
                            {fixed ? '×' : !color ? '·' : /^[1-4]$/.test(code) ? <span>{code}</span> : null}
                        </button>
                    })}
                </div>
                <p id={`${id}-help`}>{t.help}</p>
                <button type="button" className="pet-tool-btn" disabled={!canClear} onClick={() => onChange(clearDogCoatDetails(dog))}>
                    {t.clear}
                </button>
            </div>
        </details>
    )
}
