import { combineRgb, type DropdownChoice } from '@companion-module/base'
import type { TallyBits } from './tsl.js'
import { unhandledOption } from './util.js'

export const colors = {
	white: combineRgb(255, 255, 255),
	black: combineRgb(0, 0, 0),
	red: combineRgb(255, 0, 0),
	green: combineRgb(0, 255, 0),
	amber: combineRgb(255, 191, 0),
} as const

/** How a 5.0 tally is given, by the variables and the data feedback: 0 to 3 as sent, the colour's name, or a colour a button can use */
export const TallyFormat = ['number', 'name', 'colour'] as const
export type TallyFormat = (typeof TallyFormat)[number]

/** The names of the 5.0 tally values, in order */
export const TallyColourName = ['off', 'red', 'green', 'amber'] as const
export type TallyColourName = (typeof TallyColourName)[number]

export const TALLY_FORMAT_CHOICES = [
	{ id: 'number', label: 'Number (0 - 3)' },
	{ id: 'name', label: 'Name (off, red, green, amber)' },
	{ id: 'colour', label: 'Button colour' },
] as const satisfies DropdownChoice<TallyFormat>[]

/** The button colour for each 5.0 tally value, in order. Off is black, a button's usual background */
export const TALLY_BUTTON_COLOURS = [colors.black, colors.red, colors.green, colors.amber] as const

/** A 5.0 tally in the format chosen */
export function formatTally(tally: TallyBits, format: TallyFormat): number | TallyColourName {
	switch (format) {
		case 'number':
			return tally
		case 'name':
			return TallyColourName[tally]
		case 'colour':
			return TALLY_BUTTON_COLOURS[tally]
		default:
			return unhandledOption(format, tally)
	}
}
