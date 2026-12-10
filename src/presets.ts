import type { CompanionPresetDefinitions, CompanionPresetSection } from '@companion-module/base'
import type ModuleInstance from './main.js'
import type { ModuleTypes } from './main.js'
import { sortedAddresses } from './displays.js'
import { FeedbackId, STATE_CHOICES, colors } from './feedbacks.js'

export const tallyPresetId = (address: number): string => `tally_${address}`

/**
 * A button per address received: the label, green on preview, red on program. The text names the variable with the
 * module's shortname, which Companion rewrites to the connection's label.
 */
export function UpdatePresets(self: ModuleInstance): void {
	const presets: CompanionPresetDefinitions<ModuleTypes> = {}
	const addresses = sortedAddresses(self.displays)
	for (const address of addresses) {
		presets[tallyPresetId(address)] = {
			type: 'simple',
			name: `${address} (${self.displays.get(address)?.label ?? ''})`,
			style: {
				text: `$(tslumd-listener:tally_${address}_label)`,
				size: 18,
				color: colors.white,
				bgcolor: colors.black,
			},
			steps: [],
			feedbacks: [
				{
					feedbackId: FeedbackId.TallyState,
					options: { address, number: 'tally1', state: STATE_CHOICES[1].id },
					style: { color: colors.white, bgcolor: colors.green },
				},
				{
					feedbackId: FeedbackId.TallyState,
					options: { address, number: 'tally2', state: STATE_CHOICES[1].id },
					style: { color: colors.white, bgcolor: colors.red },
				},
			],
		}
	}
	const structure: CompanionPresetSection<ModuleTypes>[] =
		addresses.length > 0 ? [{ id: 'tally_state', name: 'Tally State', definitions: addresses.map(tallyPresetId) }] : []
	self.setPresetDefinitions(structure, presets)
}
