// The checks parsed JSON is read with: what a value is before it is used.

// A JSON object: not null, and not a list.
export const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

// Any string, empty or not.
export const isText = (value: unknown): value is string => typeof value === 'string'

// A string with more than white space in it.
export const isFilled = (value: unknown): value is string => isText(value) && value.trim() !== ''
