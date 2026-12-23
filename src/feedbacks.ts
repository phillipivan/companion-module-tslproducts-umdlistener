import {
	combineRgb,
	type CompanionBooleanFeedbackDefinition,
	type CompanionFeedbackDefinitions,
	type CompanionInputFieldDropdown,
	type CompanionInputFieldNumber,
	type CompanionValueFeedbackDefinition,
	type DropdownChoice,
} from '@companion-module/base'
import type ModuleInstance from './main.js'
import { sortedAddresses, v5Key, type Displays, type V5Display } from './displays.js'
import { V5_BROADCAST, type TallyBits } from './tsl.js'
import { unhandledOption } from './util.js'

export enum FeedbackId {
	/** 3.1 */
	TallyState = 'tallyState',
	/** 5.0 */
	TallyStateV5 = 'tally_state_v5',
	/** 3.1 */
	TallyData = 'tally_data',
	/** 5.0 */
	TallyDataV5 = 'tally_data_v5',
}

/** The tally a feedback reads. PVW and PGM are tallies 1 and 2 */
export const TallyNumber = ['tally1', 'tally2', 'tally3', 'tally4'] as const
export type TallyNumber = (typeof TallyNumber)[number]

export const TallyStateValue = [0, 1] as const
export type TallyStateValue = (typeof TallyStateValue)[number]

/** The three tallies of a 5.0 display, with the ids the TSL UMD sender module gives them */
export const V5Tally = ['text_tally', 'rh_tally', 'lh_tally'] as const
export type V5Tally = (typeof V5Tally)[number]

export type TallyStateOptions = { address: number; number: TallyNumber; state: TallyStateValue }
export type TallyStateV5Options = { screen: number; address: number; tally: V5Tally; colours: TallyBits[] }

export type TallyDataOptions = { address: number }
export type TallyDataV5Options = { screen: number; address: number; format: TallyFormat }

/** How the 5.0 data feedback gives a tally: 0 to 3 as sent, the colour's name, or a colour a button can use */
export const TallyFormat = ['number', 'name', 'colour'] as const
export type TallyFormat = (typeof TallyFormat)[number]

/** The names of the 5.0 tally values, in order */
export const TallyColourName = ['off', 'red', 'green', 'amber'] as const
export type TallyColourName = (typeof TallyColourName)[number]

/** What the 3.1 data feedback gives. Named as the variables are */
export type TallyData = { address: number; label: string } & Record<TallyNumber, boolean>
/** What the 5.0 data feedback gives. Named as the variables are */
export type TallyDataV5 = { screen: number; address: number; label: string; brightness: TallyBits } & Record<
	V5Tally,
	number | TallyColourName
>

export type FeedbackSchema = {
	[FeedbackId.TallyState]: { type: 'boolean'; options: TallyStateOptions }
	[FeedbackId.TallyStateV5]: { type: 'boolean'; options: TallyStateV5Options }
	[FeedbackId.TallyData]: { type: 'value'; options: TallyDataOptions; result: TallyData | null }
	[FeedbackId.TallyDataV5]: { type: 'value'; options: TallyDataV5Options; result: TallyDataV5 | null }
}

export const colors = {
	white: combineRgb(255, 255, 255),
	black: combineRgb(0, 0, 0),
	red: combineRgb(255, 0, 0),
	green: combineRgb(0, 255, 0),
	amber: combineRgb(255, 191, 0),
} as const

// 1.x listed PVW and PGM as choices of their own, with the same ids as Tally 1 and 2
export const TALLY_NUMBER_CHOICES = [
	{ id: 'tally1', label: 'Tally 1 (PVW)' },
	{ id: 'tally2', label: 'Tally 2 (PGM)' },
	{ id: 'tally3', label: 'Tally 3' },
	{ id: 'tally4', label: 'Tally 4' },
] as const satisfies DropdownChoice<TallyNumber>[]

export const STATE_CHOICES = [
	{ id: 0, label: 'Off' },
	{ id: 1, label: 'On' },
] as const satisfies DropdownChoice<TallyStateValue>[]

export const V5_TALLY_CHOICES = [
	{ id: 'text_tally', label: 'Text Tally' },
	{ id: 'rh_tally', label: 'Right Tally' },
	{ id: 'lh_tally', label: 'Left Tally' },
] as const satisfies DropdownChoice<V5Tally>[]

export const COLOUR_CHOICES = [
	{ id: 0, label: 'Off' },
	{ id: 1, label: 'Red' },
	{ id: 2, label: 'Green' },
	{ id: 3, label: 'Amber' },
] as const satisfies DropdownChoice<TallyBits>[]

export const TALLY_FORMAT_CHOICES = [
	{ id: 'number', label: 'Number (0 - 3)' },
	{ id: 'name', label: 'Name (off, red, green, amber)' },
	{ id: 'colour', label: 'Button colour' },
] as const satisfies DropdownChoice<TallyFormat>[]

/** The button colour for each 5.0 tally value, in order. Off is black, a button's usual background */
export const TALLY_BUTTON_COLOURS = [colors.black, colors.red, colors.green, colors.amber] as const

/** Red is program and green preview, and amber is both */
export const PROGRAM_COLOURS: readonly TallyBits[] = [COLOUR_CHOICES[1].id, COLOUR_CHOICES[3].id]
export const PREVIEW_COLOURS: readonly TallyBits[] = [COLOUR_CHOICES[2].id, COLOUR_CHOICES[3].id]

export const NO_ADDRESS = -1

/** An address for each display received so far, with the label it had then */
export function addressChoices(displays: Displays): DropdownChoice<number>[] {
	const choices = sortedAddresses(displays).map((address) => ({
		id: address,
		label: `${address} (${displays.get(address)?.label ?? ''})`,
	}))
	return choices.length > 0 ? choices : [{ id: NO_ADDRESS, label: 'No tally data received yet...' }]
}

/** The index into a display's tallies, or undefined for a value this version doesn't offer */
export function tallyIndex(tally: TallyNumber): 0 | 1 | 2 | 3 | undefined {
	switch (tally) {
		case 'tally1':
			return 0
		case 'tally2':
			return 1
		case 'tally3':
			return 2
		case 'tally4':
			return 3
		default:
			return unhandledOption(tally, undefined)
	}
}

/** The colour of one of a 5.0 display's tallies, or undefined for a tally this version doesn't offer */
function v5TallyColour(display: V5Display, tally: V5Tally): TallyBits | undefined {
	switch (tally) {
		case 'text_tally':
			return display.textTally
		case 'rh_tally':
			return display.rhTally
		case 'lh_tally':
			return display.lhTally
		default:
			return unhandledOption(tally, undefined)
	}
}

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

function addressOption(self: ModuleInstance): CompanionInputFieldDropdown<'address', number> {
	const addresses = addressChoices(self.displays)
	return {
		type: 'dropdown',
		label: 'Tally Address',
		id: 'address',
		// The lowest address received, which can't be indexed as the list is only known at runtime
		default: addresses[0].id,
		choices: addresses,
	}
}

function screenOption(): CompanionInputFieldNumber<'screen'> {
	return {
		type: 'number',
		label: 'Screen',
		id: 'screen',
		default: 0,
		min: 0,
		max: V5_BROADCAST,
		asInteger: true,
	}
}

function v5AddressOption(): CompanionInputFieldNumber<'address'> {
	return {
		type: 'number',
		label: 'Tally Address',
		id: 'address',
		default: 1,
		min: 0,
		max: V5_BROADCAST - 1,
		asInteger: true,
	}
}

function tallyState(self: ModuleInstance): CompanionBooleanFeedbackDefinition<TallyStateOptions> {
	return {
		type: 'boolean',
		name: 'Show Tally State On Button',
		description: 'Indicate if Selected Address Tally is in X State',
		defaultStyle: {
			color: colors.white,
			bgcolor: colors.red,
		},
		options: [
			addressOption(self),
			{
				type: 'dropdown',
				label: 'Tally Number',
				id: 'number',
				default: TALLY_NUMBER_CHOICES[1].id,
				choices: TALLY_NUMBER_CHOICES,
			},
			{
				type: 'dropdown',
				label: 'Indicate in X Status',
				id: 'state',
				default: STATE_CHOICES[1].id,
				choices: STATE_CHOICES,
			},
		],
		callback: ({ id, options }) => {
			// An expression may give a string
			const address = Number(options.address)
			// Before anything else, so a feedback moved to an address not yet received leaves the one it had
			self.tallyFeedbacks.subscribe(id, address)
			const display = self.displays.get(address)
			const index = tallyIndex(options.number)
			if (!display || index === undefined) return false
			return display.tallies[index] === (Number(options.state) === 1)
		},
		unsubscribe: ({ id }) => self.tallyFeedbacks.unsubscribe(id),
	}
}

function tallyStateV5(self: ModuleInstance): CompanionBooleanFeedbackDefinition<TallyStateV5Options> {
	return {
		type: 'boolean',
		name: 'Show TSL 5.0 Tally Colour On Button',
		description: 'Indicate if a tally of the selected screen and address is one of the selected colours',
		defaultStyle: {
			color: colors.white,
			bgcolor: colors.red,
		},
		options: [
			screenOption(),
			v5AddressOption(),
			{
				type: 'dropdown',
				label: 'Tally',
				id: 'tally',
				default: V5_TALLY_CHOICES[0].id,
				choices: V5_TALLY_CHOICES,
			},
			{
				type: 'multidropdown',
				label: 'Is Any Of',
				id: 'colours',
				default: [...PROGRAM_COLOURS],
				choices: COLOUR_CHOICES,
				sortSelection: true,
			},
		],
		callback: ({ id, options }) => {
			// An expression may give strings
			const screen = Number(options.screen)
			const address = Number(options.address)
			// Before anything else, so a feedback moved to a display not yet received leaves the one it had
			self.tallyV5Feedbacks.subscribe(id, v5Key({ screen, address }))
			const display = self.screens.get(screen)?.get(address)
			const colour = display && v5TallyColour(display, options.tally)
			// An expression may also give one colour rather than a list
			return colour !== undefined && [options.colours].flat().map(Number).includes(colour)
		},
		unsubscribe: ({ id }) => self.tallyV5Feedbacks.unsubscribe(id),
	}
}

function tallyData(self: ModuleInstance): CompanionValueFeedbackDefinition<TallyDataOptions, TallyData | null> {
	return {
		type: 'value',
		name: 'Tally Data',
		description: 'The label and tallies of the selected address, as a JSON object. Null until it is received',
		options: [addressOption(self)],
		callback: ({ id, options }) => {
			const address = Number(options.address)
			self.tallyFeedbacks.subscribe(id, address)
			const display = self.displays.get(address)
			if (!display) return null
			const [tally1, tally2, tally3, tally4] = display.tallies
			return { address, label: display.label, tally1, tally2, tally3, tally4 }
		},
		unsubscribe: ({ id }) => self.tallyFeedbacks.unsubscribe(id),
	}
}

function tallyDataV5(self: ModuleInstance): CompanionValueFeedbackDefinition<TallyDataV5Options, TallyDataV5 | null> {
	return {
		type: 'value',
		name: 'TSL 5.0 Tally Data',
		description:
			'The label, tallies and brightness of the selected screen and address, as a JSON object. Null until it is received',
		options: [
			screenOption(),
			v5AddressOption(),
			{
				type: 'dropdown',
				label: 'Tallies As',
				id: 'format',
				default: TALLY_FORMAT_CHOICES[0].id,
				choices: TALLY_FORMAT_CHOICES,
				tooltip: 'Button colour gives a number to use as a background or text colour. Off is black',
			},
		],
		callback: ({ id, options }) => {
			const screen = Number(options.screen)
			const address = Number(options.address)
			self.tallyV5Feedbacks.subscribe(id, v5Key({ screen, address }))
			const display = self.screens.get(screen)?.get(address)
			if (!display) return null
			return {
				screen,
				address,
				label: display.label,
				text_tally: formatTally(display.textTally, options.format),
				rh_tally: formatTally(display.rhTally, options.format),
				lh_tally: formatTally(display.lhTally, options.format),
				brightness: display.brightness,
			}
		},
		unsubscribe: ({ id }) => self.tallyV5Feedbacks.unsubscribe(id),
	}
}

/** The feedbacks for the protocol selected. The others are not offered */
export function UpdateFeedbacks(self: ModuleInstance): void {
	const v5 = self.config.protocol === 'tsl5.0'
	const feedbacks: CompanionFeedbackDefinitions<FeedbackSchema> = {
		[FeedbackId.TallyState]: v5 ? undefined : tallyState(self),
		[FeedbackId.TallyStateV5]: v5 ? tallyStateV5(self) : undefined,
		[FeedbackId.TallyData]: v5 ? undefined : tallyData(self),
		[FeedbackId.TallyDataV5]: v5 ? tallyDataV5(self) : undefined,
	}
	self.setFeedbackDefinitions(feedbacks)
}
