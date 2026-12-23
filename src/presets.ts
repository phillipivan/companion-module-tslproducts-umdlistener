import type { CompanionPresetDefinitions, CompanionPresetSection } from '@companion-module/base'
import { colors } from './colours.js'
import type ModuleInstance from './main.js'
import type { ModuleTypes } from './main.js'
import { sortedAddresses, sortedLocations, type V5Location } from './displays.js'
import {
	FeedbackId,
	PREVIEW_COLOURS,
	PROGRAM_COLOURS,
	STATE_CHOICES,
	V5_TALLY_CHOICES,
	type FeedbackSchema,
} from './feedbacks.js'
import type { TallyBits } from './tsl.js'

type Presets = CompanionPresetDefinitions<ModuleTypes>
type Section = CompanionPresetSection<ModuleTypes>
/** The boolean feedbacks, which can style a button */
type StyleFeedbackId = FeedbackId.TallyState | FeedbackId.TallyStateV5
type PresetFeedback = {
	[K in StyleFeedbackId]: { feedbackId: K; options: FeedbackSchema[K]['options'] }
}[StyleFeedbackId]

export const tallyPresetId = (address: number): string => `tally_${address}`
export const v5PresetId = ({ screen, address }: V5Location): string => `screen_${screen}_tally_${address}`

/**
 * A display's label, green on preview, red on program. The text names the variable with the module's shortname, which
 * Companion rewrites to the connection's label.
 */
function tallyPreset(
	name: string,
	labelVariable: string,
	preview: PresetFeedback,
	program: PresetFeedback,
): Presets[string] {
	return {
		type: 'simple',
		name,
		style: {
			text: `$(tslumd-listener:${labelVariable})`,
			size: 18,
			color: colors.white,
			bgcolor: colors.black,
		},
		steps: [],
		feedbacks: [
			{ ...preview, style: { color: colors.white, bgcolor: colors.green } },
			{ ...program, style: { color: colors.white, bgcolor: colors.red } },
		],
	}
}

function v31Presets(self: ModuleInstance, presets: Presets): Section[] {
	const addresses = sortedAddresses(self.displays)
	for (const address of addresses) {
		const feedback = (number: 'tally1' | 'tally2'): PresetFeedback => ({
			feedbackId: FeedbackId.TallyState,
			options: { address, number, state: STATE_CHOICES[1].id },
		})
		presets[tallyPresetId(address)] = tallyPreset(
			`${address} (${self.displays.get(address)?.label ?? ''})`,
			`tally_${address}_label`,
			feedback('tally1'),
			feedback('tally2'),
		)
	}
	return addresses.length > 0
		? [{ id: 'tally_state', name: 'Tally State', definitions: addresses.map(tallyPresetId) }]
		: []
}

/** A section per screen. The text tally gives program and preview */
function v5Presets(self: ModuleInstance, presets: Presets): Section[] {
	const sections = new Map<number, string[]>()
	for (const location of sortedLocations(self.screens)) {
		const { screen, address } = location
		const feedback = (colours: readonly TallyBits[]): PresetFeedback => ({
			feedbackId: FeedbackId.TallyStateV5,
			options: { screen, address, tally: V5_TALLY_CHOICES[0].id, colours: [...colours] },
		})
		const id = v5PresetId(location)
		presets[id] = tallyPreset(
			`${address} (${self.screens.get(screen)?.get(address)?.label ?? ''})`,
			`screen_${screen}_tally_${address}_label`,
			feedback(PREVIEW_COLOURS),
			feedback(PROGRAM_COLOURS),
		)
		const ids = sections.get(screen)
		if (ids) ids.push(id)
		else sections.set(screen, [id])
	}
	return [...sections].map(([screen, definitions]) => ({
		id: `screen_${screen}`,
		name: `Screen ${screen} Tally State`,
		definitions,
	}))
}

/** A button per display received in the protocol selected */
export function UpdatePresets(self: ModuleInstance): void {
	const presets: Presets = {}
	const structure = self.config.protocol === 'tsl5.0' ? v5Presets(self, presets) : v31Presets(self, presets)
	self.setPresetDefinitions(structure, presets)
}
