import type { CompanionVariableDefinitions } from '@companion-module/base'
import type ModuleInstance from './main.js'
import { sortedAddresses, type Display } from './displays.js'
import type { TallyBits } from './tsl.js'

/** The module_state values. Kept as 1.x wrote them, as triggers may compare against them */
export const ModuleState = {
	Waiting: 'Waiting for Data...',
	ListeningUdp: 'Listening on UDP, Waiting for Data...',
	ListeningTcp: 'Listening on TCP',
	Received: 'Tally Data Received.',
	Error: 'Error - See Log.',
} as const
export type ModuleState = (typeof ModuleState)[keyof typeof ModuleState]

type TrueFalse = 'True' | 'False'
type TallyField = 'pvw' | 'pgm' | 'tally1' | 'tally2' | 'tally3' | 'tally4'
type V5Field = 'rh_tally' | 'text_tally' | 'lh_tally' | 'brightness' | 'reserved' | 'control_data'

export type VariablesSchema = { module_state: ModuleState } & {
	[K in `tally_${number}_label`]: string
} & {
	[K in `tally_${number}_${TallyField}`]: TrueFalse
} & {
	[K in `tally_${number}_${V5Field}`]: TallyBits | number
}

const TALLY_FIELDS = [
	['pvw', 'PVW'],
	['pgm', 'PGM'],
	['tally1', 'Tally 1'],
	['tally2', 'Tally 2'],
	['tally3', 'Tally 3'],
	['tally4', 'Tally 4'],
] as const satisfies [TallyField, string][]

const V5_FIELDS = [
	['rh_tally', 'RH Tally'],
	['text_tally', 'Text Tally'],
	['lh_tally', 'LH Tally'],
	['brightness', 'Brightness'],
	['reserved', 'Reserved'],
	['control_data', 'Control Data'],
] as const satisfies [V5Field, string][]

/** module_state, and a set per address received. The 5.0 fields are defined only while the protocol is 5.0 */
export function UpdateVariableDefinitions(self: ModuleInstance): void {
	const definitions: CompanionVariableDefinitions<VariablesSchema> = {
		module_state: { name: 'Module State' },
	}
	const v5 = self.config.protocol === 'tsl5.0'
	for (const address of sortedAddresses(self.displays)) {
		definitions[`tally_${address}_label`] = { name: `Tally ${address} Label` }
		for (const [field, name] of TALLY_FIELDS) {
			definitions[`tally_${address}_${field}`] = { name: `Tally ${address} ${name}` }
		}
		if (v5) {
			for (const [field, name] of V5_FIELDS) {
				definitions[`tally_${address}_${field}`] = { name: `Tally ${address} ${name}` }
			}
		}
	}
	self.setVariableDefinitions(definitions)
}

const trueFalse = (on: boolean): TrueFalse => (on ? 'True' : 'False')

/** The variable values for one address. PVW and PGM are tallies 1 and 2 */
export function displayValues(address: number, display: Display): Partial<VariablesSchema> {
	const [t1, t2, t3, t4] = display.tallies
	// Assigned one by one: a computed template key in an object literal widens to string
	const values: Partial<VariablesSchema> = {}
	values[`tally_${address}_label`] = display.label
	values[`tally_${address}_pvw`] = trueFalse(t1)
	values[`tally_${address}_pgm`] = trueFalse(t2)
	values[`tally_${address}_tally1`] = trueFalse(t1)
	values[`tally_${address}_tally2`] = trueFalse(t2)
	values[`tally_${address}_tally3`] = trueFalse(t3)
	values[`tally_${address}_tally4`] = trueFalse(t4)
	if (display.v5) {
		values[`tally_${address}_rh_tally`] = display.v5.rhTally
		values[`tally_${address}_text_tally`] = display.v5.textTally
		values[`tally_${address}_lh_tally`] = display.v5.lhTally
		values[`tally_${address}_brightness`] = display.v5.brightness
		values[`tally_${address}_reserved`] = display.v5.reserved
		values[`tally_${address}_control_data`] = display.v5.controlData
	}
	return values
}

/** Sets the variables of the addresses given, or of every address */
export function UpdateVariableValues(self: ModuleInstance, addresses: Iterable<number> = self.displays.keys()): void {
	const values: Partial<VariablesSchema> = {}
	for (const address of addresses) {
		const display = self.displays.get(address)
		if (display) Object.assign(values, displayValues(address, display))
	}
	if (Object.keys(values).length > 0) self.setVariableValues(values)
}
