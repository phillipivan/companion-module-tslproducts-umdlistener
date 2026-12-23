import {
	ButtonGraphicsDecorationType,
	type CompanionLayeredButtonPresetDefinition,
	type CompanionPresetDefinitions,
	type CompanionPresetGroup,
	type CompanionPresetSection,
} from '@companion-module/base'
import { colors, TALLY_FORMAT_CHOICES } from './colours.js'
import { CompositeElementId, CORNER_MARGIN, CORNER_SIZE } from './composites.js'
import type { TallyDataV5 } from './data.js'
import type ModuleInstance from './main.js'
import type { ModuleTypes } from './main.js'
import { sortedAddresses, sortedLocations } from './displays.js'
import { FeedbackId, STATE_CHOICES, type TallyStateOptions } from './feedbacks.js'

type Presets = CompanionPresetDefinitions<ModuleTypes>
type Section = CompanionPresetSection<ModuleTypes>

export const tallyPresetId = (address: number): string => `tally_${address}`
/** The one 5.0 preset, which a template group per screen repeats for each address */
export const V5_PRESET_ID = 'tally_v5'

/**
 * A display's label, green on preview, red on program. The text names the variable with the module's shortname, which
 * Companion rewrites to the connection's label.
 */
function tallyPreset(address: number, label: string): Presets[string] {
	const options = (number: 'tally1' | 'tally2'): TallyStateOptions => ({
		address,
		number,
		state: STATE_CHOICES[1].id,
	})
	return {
		type: 'simple',
		name: `${address} (${label})`,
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
				options: options('tally1'),
				style: { color: colors.white, bgcolor: colors.green },
			},
			{
				feedbackId: FeedbackId.TallyState,
				options: options('tally2'),
				style: { color: colors.white, bgcolor: colors.red },
			},
		],
	}
}

function v31Presets(self: ModuleInstance, presets: Presets): Section[] {
	const addresses = sortedAddresses(self.displays)
	for (const address of addresses) {
		presets[tallyPresetId(address)] = tallyPreset(address, self.displays.get(address)?.label ?? '')
	}
	return addresses.length > 0
		? [{ id: 'tally_state', name: 'Tally State', definitions: addresses.map(tallyPresetId) }]
		: []
}

/** The 5.0 preset's local variables. The template groups set the screen and address */
export const SCREEN_VARIABLE = 'screen'
export const ADDRESS_VARIABLE = 'address'
export const TALLY_VARIABLE = 'tally'
export const TEXT_SIZE_VARIABLE = 'text_size'
/** A percentage of the label element's height. About the size 18 of the 3.1 presets */
export const DEFAULT_TEXT_SIZE = 40

const expression = (value: string) => ({ isExpression: true, value }) as const
/** A field of the data feedback's object. Undefined until the display is received, as the object is then null */
const field = (name: keyof TallyDataV5): string => `$(local:${TALLY_VARIABLE})?.${name}`

/**
 * A 5.0 display's label in the colour of its text tally, over a square in each lower corner for its left and right
 * tallies. Everything comes from one data feedback, for the screen and address in the button's local variables.
 */
function v5Preset(): CompanionLayeredButtonPresetDefinition<ModuleTypes> {
	return {
		type: 'layered',
		name: 'TSL 5.0 Tally',
		notes: `Change the "${SCREEN_VARIABLE}" and "${ADDRESS_VARIABLE}" local variables to show another display, and "${TEXT_SIZE_VARIABLE}" to resize the label.`,
		localVariables: [
			{ variableType: 'simple', variableName: SCREEN_VARIABLE, startupValue: 0 },
			{ variableType: 'simple', variableName: ADDRESS_VARIABLE, startupValue: 1 },
			{ variableType: 'simple', variableName: TEXT_SIZE_VARIABLE, startupValue: DEFAULT_TEXT_SIZE },
			{
				variableType: 'feedback',
				variableName: TALLY_VARIABLE,
				feedbackId: FeedbackId.TallyDataV5,
				options: {
					screen: expression(`$(local:${SCREEN_VARIABLE})`),
					address: expression(`$(local:${ADDRESS_VARIABLE})`),
					format: TALLY_FORMAT_CHOICES[2].id,
				},
			},
		],
		// The top bar would take height from the elements, so the corners would not be square
		canvas: { decoration: ButtonGraphicsDecorationType.Border },
		elements: [
			{
				type: 'box',
				id: 'background',
				name: 'Background',
				x: 0,
				y: 0,
				width: 100,
				height: 100,
				color: colors.black,
			},
			{
				type: 'text',
				id: 'label',
				name: 'Label',
				x: 0,
				y: 0,
				width: 100,
				height: 100 - CORNER_SIZE - CORNER_MARGIN,
				text: expression(`${field('label')} ?? ''`),
				fontsize: expression(`$(local:${TEXT_SIZE_VARIABLE})`),
				fontsizeAllowShrink: true,
				// Off is black, which is 0 and would not show on the background, so it gives white
				color: expression(`${field('text_tally')} || ${colors.white}`),
				halign: 'center',
				valign: 'center',
			},
			{
				type: 'composite',
				id: 'corners',
				name: 'Left and Right Tallies',
				elementId: CompositeElementId.TallyCorners,
				x: 0,
				y: 0,
				width: 100,
				height: 100,
				options: {
					lh_tally: expression(`${field('lh_tally')} ?? ${colors.black}`),
					rh_tally: expression(`${field('rh_tally')} ?? ${colors.black}`),
				},
			},
		],
		feedbacks: [],
		steps: [],
	}
}

/** A group per screen, with a button for each address received on it */
function v5Presets(self: ModuleInstance, presets: Presets): Section[] {
	const screens = Map.groupBy(sortedLocations(self.screens), ({ screen }) => screen)
	if (screens.size === 0) return []
	presets[V5_PRESET_ID] = v5Preset()
	const groups = [...screens].map(([screen, locations]): CompanionPresetGroup<ModuleTypes> => ({
		id: `screen_${screen}`,
		type: 'template',
		name: `Screen ${screen}`,
		presetId: V5_PRESET_ID,
		templateVariableName: ADDRESS_VARIABLE,
		templateValues: locations.map(({ address }) => ({
			name: `${address} (${self.screens.get(screen)?.get(address)?.label ?? ''})`,
			value: address,
		})),
		commonVariableValues: { [SCREEN_VARIABLE]: screen },
	}))
	return [{ id: 'tally_state', name: 'Tally State', definitions: groups }]
}

/** A button per display received in the protocol selected */
export function UpdatePresets(self: ModuleInstance): void {
	const presets: Presets = {}
	const structure = self.config.protocol === 'tsl5.0' ? v5Presets(self, presets) : v31Presets(self, presets)
	self.setPresetDefinitions(structure, presets)
}
