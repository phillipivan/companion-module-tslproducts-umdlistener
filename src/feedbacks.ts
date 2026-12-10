import { combineRgb, type CompanionFeedbackDefinitions, type DropdownChoice } from '@companion-module/base'
import type ModuleInstance from './main.js'
import { sortedAddresses, type Displays } from './displays.js'
import { unhandledOption } from './util.js'

export enum FeedbackId {
	TallyState = 'tallyState',
}

/** The tally a feedback reads. PVW and PGM are tallies 1 and 2 */
export const TallyNumber = ['tally1', 'tally2', 'tally3', 'tally4'] as const
export type TallyNumber = (typeof TallyNumber)[number]

export const TallyStateValue = [0, 1] as const
export type TallyStateValue = (typeof TallyStateValue)[number]

export type FeedbackSchema = {
	[FeedbackId.TallyState]: {
		type: 'boolean'
		options: { address: number; number: TallyNumber; state: TallyStateValue }
	}
}

export const colors = {
	white: combineRgb(255, 255, 255),
	black: combineRgb(0, 0, 0),
	red: combineRgb(255, 0, 0),
	green: combineRgb(0, 255, 0),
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

export function UpdateFeedbacks(self: ModuleInstance): void {
	const addresses = addressChoices(self.displays)
	const feedbacks: CompanionFeedbackDefinitions<FeedbackSchema> = {
		[FeedbackId.TallyState]: {
			type: 'boolean',
			name: 'Show Tally State On Button',
			description: 'Indicate if Selected Address Tally is in X State',
			defaultStyle: {
				color: colors.white,
				bgcolor: colors.red,
			},
			options: [
				{
					type: 'dropdown',
					label: 'Tally Address',
					id: 'address',
					// The lowest address received, which can't be indexed as the list is only known at runtime
					default: addresses[0].id,
					choices: addresses,
				},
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
		},
	}
	self.setFeedbackDefinitions(feedbacks)
}
