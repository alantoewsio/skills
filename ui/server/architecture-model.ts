// The Architecture Model the visual skills draw on, as the architecture-visuals
// skill's MODEL.md shapes it: where a repo keeps it, whether a model is one,
// and whether it is stale. Mapping runs before a visual skill when the model
// is missing or stale, and only a model that checks out here is written.

import { posix } from 'node:path'

import { isFilled, isObject } from './json-shape.ts'

// Where map-architecture keeps the model, from the project root.
export const MODEL_PATH = 'docs/architecture/model.json'

// An ID: short, stable, kebab-case.
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const EDGE_KINDS = ['call', 'event', 'data']

type Model = { mappedAt: string; components: { id: string; paths: string[] }[] }

// The model `text` holds, or every way it falls short of MODEL.md's shape:
// layers, components with IDs, a layer and paths, edges whose ends are
// components, externals or actors, and the commit it was mapped at.
export const checkModel = (text: string): { model: Model } | { problems: string[] } => {
  let raw: unknown

  try {
    raw = JSON.parse(text)
  } catch {
    return { problems: ['the model is not JSON'] }
  }

  if (!isObject(raw)) {
    return { problems: ['the model is not a JSON object'] }
  }

  const problems: string[] = []
  const ids = new Set<string>()
  // Every listed thing of a kind: its ID checked and kept, once in the model.
  const listed = (key: string, what: string, isRequired: boolean): Record<string, unknown>[] => {
    const list = raw[key]

    if (list === undefined && !isRequired) {
      return []
    }

    if (!Array.isArray(list) || (isRequired && list.length === 0)) {
      problems.push(`it has no ${key}`)

      return []
    }

    return list.flatMap((one: unknown, at) => {
      if (!isObject(one)) {
        problems.push(`${what} ${at + 1} is not an object`)

        return []
      }

      if (!isFilled(one.id) || !ID.test(one.id)) {
        problems.push(`${what} ${isFilled(one.id) ? one.id : at + 1} has no kebab-case id`)
      } else if (ids.has(one.id)) {
        problems.push(`the id ${one.id} is used twice`)
      } else {
        ids.add(one.id)
      }

      if (!isFilled(one.name)) {
        problems.push(`${what} ${isFilled(one.id) ? one.id : at + 1} has no name`)
      }

      return [one]
    })
  }

  if (!isFilled(raw.mappedAt)) {
    problems.push('it has no mappedAt commit')
  }

  const layers = listed('layers', 'layer', true)
  const layerIds = new Set(layers.map(layer => layer.id))
  const components = listed('components', 'component', true)

  for (const component of components) {
    const name = isFilled(component.id) ? component.id : 'a component'

    if (!layerIds.has(component.layer)) {
      problems.push(`component ${name} is in layer ${String(component.layer)}, which the model doesn't have`)
    }

    if (!Array.isArray(component.paths) || component.paths.length === 0 || !component.paths.every(isFilled)) {
      problems.push(`component ${name} has no paths`)
    }
  }

  const externals = listed('externals', 'external', false)
  const actors = listed('actors', 'actor', false)
  // An edge runs between components, externals and actors, never a layer.
  const ends = new Set([...components, ...externals, ...actors].flatMap(one => (isFilled(one.id) ? [one.id] : [])))

  if (raw.edges !== undefined && !Array.isArray(raw.edges)) {
    problems.push('its edges are not a list')
  }

  for (const edge of Array.isArray(raw.edges) ? (raw.edges as unknown[]) : []) {
    if (!isObject(edge)) {
      problems.push('an edge is not an object')
      continue
    }

    for (const end of [edge.from, edge.to]) {
      if (!isFilled(end) || !ends.has(end)) {
        problems.push(`an edge from ${String(edge.from)} to ${String(edge.to)} ends at ${String(end)}, which the model doesn't have`)
      }
    }

    if (edge.kind !== undefined && !EDGE_KINDS.includes(String(edge.kind))) {
      problems.push(`the edge from ${String(edge.from)} to ${String(edge.to)} is of kind ${String(edge.kind)}, not call, event or data`)
    }
  }

  return problems.length > 0 ? { problems } : { model: raw as unknown as Model }
}

// Whether any of `changed` (paths from the project root) falls under a
// component's paths: then the model may be stale.
export const isStaleFor = (model: Model, changed: readonly string[]): boolean =>
  changed.some(file => model.components.some(component => component.paths.some(glob => posix.matchesGlob(file, glob))))
