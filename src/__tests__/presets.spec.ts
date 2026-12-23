import { ParseExpression, ResolveExpression } from '@companion-app/expressions'
import type { JsonValue } from '@companion-module/base'
import { describe, expect, it } from 'vitest'
import { colors } from '../colours.js'
import { CompositeElementId, UpdateCompositeElements } from '../composites.js'
import type { V5Display } from '../displays.js'
import { FeedbackId, type TallyDataV5Options } from '../feedbacks.js'
import { UpdatePresets, V5_PRESET_ID } from '../presets.js'
import type { TallyBits } from '../tsl.js'
import { fakeInstance } from './fixtures.js'

/** Evaluates with Companion's own engine and the options it passes (shared-lib/lib/Expressions.ts) */
function evaluate(value: unknown, variables: Record<string, JsonValue | undefined>): unknown {
	if (!value || typeof value !== 'object' || !('isExpression' in value) || !('value' in value)) return value
	if (!value.isExpression) return value.value
	return ResolveExpression(ParseExpression(String(value.value)), {
		getVariableValue: (idOrLabel, name) => {
			const id = name === undefined ? idOrLabel : `${idOrLabel}:${name}`
			if (!(id in variables)) throw new Error(`No variable ${id}`)
			return variables[id]
		},
		unknownVariableValue: '$NA',
		parseVariables: null,
		stringConcatenation: false,
		processTemplateEscapes: false,
	})
}

const display = (label: string, textTally: TallyBits, lhTally: TallyBits, rhTally: TallyBits): V5Display => ({
	label,
	textTally,
	lhTally,
	rhTally,
	brightness: 3,
})

function v5Instance() {
	const fake = fakeInstance({ protocol: 'tsl5.0' })
	fake.self.screens.set(1, new Map([[4, display('CAM 4', 1, 2, 3)]]))
	fake.self.screens.set(
		0,
		new Map([
			[7, display('SEVEN', 0, 0, 0)],
			[4, display('FOUR', 3, 1, 0)],
		]),
	)
	UpdatePresets(fake.instance)
	UpdateCompositeElements(fake.instance)
	const [structure, presets] = fake.self.setPresetDefinitions.mock.calls[0]
	return { ...fake, structure, presets }
}

/** What a button placed from the preset shows, from the real data feedback and composite definition */
function draw(screen: number, address: number, changed: Record<string, JsonValue> = {}) {
	const { presets, self, tallyDataV5 } = v5Instance()
	const preset = presets[V5_PRESET_ID]
	if (!preset || preset.type !== 'layered') throw new Error('No layered preset')
	const variables: Record<string, JsonValue | undefined> = {}
	for (const local of preset.localVariables ?? []) {
		if (local.variableType === 'simple') variables[`local:${local.variableName}`] = local.startupValue
	}
	// As the template group sets them
	Object.assign(variables, { 'local:screen': screen, 'local:address': address, ...changed })
	for (const local of preset.localVariables ?? []) {
		if (local.variableType !== 'feedback') continue
		expect(local.feedbackId).toBe(FeedbackId.TallyDataV5)
		const options = Object.fromEntries(Object.entries(local.options).map(([k, v]) => [k, evaluate(v, variables)]))
		variables[`local:${local.variableName}`] = tallyDataV5().callback({
			id: 'a',
			options: options as TallyDataV5Options,
		})
	}

	const text = preset.elements.find((element) => element.type === 'text')
	const composite = preset.elements.find((element) => element.type === 'composite')
	if (!text || !composite) throw new Error('Missing element')
	const definition = self.setCompositeElementDefinitions.mock.calls[0][0][composite.elementId]
	if (!definition) throw new Error('No composite definition')
	const options = Object.fromEntries(
		Object.entries(composite.options).map(([k, v]) => [`options:${k}`, evaluate(v, variables) as JsonValue]),
	)
	const corners = definition.elements.map((element) => {
		if (element.type !== 'box') throw new Error('Not a box')
		const { x, y, width, height } = element
		return { x, y, width, height, color: evaluate(element.color, options) }
	})
	return {
		text: evaluate(text.text, variables),
		color: evaluate(text.color, variables),
		size: evaluate(text.fontsize, variables),
		corners,
	}
}

describe('TSL 5.0 presets', () => {
	it('has a group per screen, templated by address', () => {
		const { structure, presets } = v5Instance()
		expect(Object.keys(presets)).toEqual([V5_PRESET_ID])
		const group = { type: 'template', presetId: V5_PRESET_ID, templateVariableName: 'address' }
		expect(structure).toEqual([
			{
				id: 'tally_state',
				name: 'Tally State',
				definitions: [
					{
						...group,
						id: 'screen_0',
						name: 'Screen 0',
						templateValues: [
							{ name: '4 (FOUR)', value: 4 },
							{ name: '7 (SEVEN)', value: 7 },
						],
						commonVariableValues: { screen: 0 },
					},
					{
						...group,
						id: 'screen_1',
						name: 'Screen 1',
						templateValues: [{ name: '4 (CAM 4)', value: 4 }],
						commonVariableValues: { screen: 1 },
					},
				],
			},
		])
	})

	it('has none until a display is received', () => {
		const { self, instance } = fakeInstance({ protocol: 'tsl5.0' })
		UpdatePresets(instance)
		expect(self.setPresetDefinitions).toHaveBeenCalledWith([], {})
	})

	it('colours the text, lower left and lower right by the text, left and right tallies', () => {
		// 2px in from the sides and bottom of a 72px button
		const margin = (2 / 72) * 100
		const square = { y: 75 - margin, width: 25, height: 25 }
		expect(draw(1, 4)).toEqual({
			text: 'CAM 4',
			color: colors.red,
			size: 40,
			corners: [
				{ ...square, x: margin, color: colors.green },
				{ ...square, x: 75 - margin, color: colors.amber },
			],
		})
		expect(draw(0, 4)).toMatchObject({
			text: 'FOUR',
			color: colors.amber,
			corners: [{ color: colors.red }, { color: colors.black }],
		})
	})

	it('sizes the text by its local variable', () => {
		expect(draw(1, 4, { 'local:text_size': 60 }).size).toBe(60)
	})

	it('has white text when the text tally is off, and before the display is received', () => {
		const off = { color: colors.white, corners: [{ color: colors.black }, { color: colors.black }] }
		expect(draw(0, 7)).toMatchObject({ ...off, text: 'SEVEN' })
		expect(draw(0, 99)).toMatchObject({ ...off, text: '' })
	})
})

describe('TSL 3.1 presets', () => {
	it('has a button per address, green on preview and red on program', () => {
		const { self, instance } = fakeInstance()
		self.displays.set(4, { label: 'CAM 4', tallies: [false, false, false, false] })
		UpdatePresets(instance)
		UpdateCompositeElements(instance)
		const [structure, presets] = self.setPresetDefinitions.mock.calls[0]
		expect(structure).toEqual([{ id: 'tally_state', name: 'Tally State', definitions: ['tally_4'] }])
		expect(presets['tally_4']).toMatchObject({
			type: 'simple',
			name: '4 (CAM 4)',
			style: { text: '$(tslumd-listener:tally_4_label)' },
			feedbacks: [
				{ options: { address: 4, number: 'tally1', state: 1 }, style: { bgcolor: colors.green } },
				{ options: { address: 4, number: 'tally2', state: 1 }, style: { bgcolor: colors.red } },
			],
		})
		expect(self.setCompositeElementDefinitions.mock.calls[0][0][CompositeElementId.TallyCorners]).toBeUndefined()
	})
})
