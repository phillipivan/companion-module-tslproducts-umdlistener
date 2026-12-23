import type { CompanionVariableDefinitions } from '@companion-module/base'
import { formatTally, type TallyColourName, type TallyFormat } from './colours.js'
import { tallyDataOf, tallyDataV5Of, type TallyData, type TallyDataV5 } from './data.js'
import type ModuleInstance from './main.js'
import { sortedAddresses, sortedLocations, type Display, type V5Display, type V5Location } from './displays.js'
import type { TallyBits, V31Message, V5Message } from './tsl.js'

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
type V5TallyField = 'text_tally' | 'rh_tally' | 'lh_tally'
type V5Field = V5TallyField | 'brightness'

/** The last display message received, from any sender */
export type LastMessage = {
	time: Date
	/** The sender's IP address */
	host: string
	/** As sent, but with the label filter applied. A broadcast keeps the broadcast address */
	message: V31Message | V5Message
}

/** 3.1 variables are per address, and 5.0 ones per screen and address */
export type VariablesSchema = {
	module_state: ModuleState
	/** ISO 8601, in UTC */
	last_message_timestamp: string
	last_message_host: string
	last_message_data: TallyData | TallyDataV5
} & {
	[K in `tally_${number}_label`]: string
} & {
	[K in `tally_${number}_${TallyField}`]: TrueFalse
} & {
	[K in `screen_${number}_tally_${number}_label`]: string
} & {
	[K in `screen_${number}_tally_${number}_${V5TallyField}`]: number | TallyColourName
} & {
	[K in `screen_${number}_tally_${number}_brightness`]: TallyBits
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
	['text_tally', 'Text Tally'],
	['rh_tally', 'Right Tally'],
	['lh_tally', 'Left Tally'],
	['brightness', 'Brightness'],
] as const satisfies [V5Field, string][]

/** module_state, the last message, and a set for each display received in the protocol selected */
export function UpdateVariableDefinitions(self: ModuleInstance): void {
	const definitions: CompanionVariableDefinitions<VariablesSchema> = {
		module_state: { name: 'Module State' },
		last_message_timestamp: { name: 'Last Message Timestamp' },
		last_message_host: { name: 'Last Message Host' },
		last_message_data: { name: 'Last Message Tally Data' },
	}
	if (self.config.protocol === 'tsl5.0') {
		for (const { screen, address } of sortedLocations(self.screens)) {
			const name = `Screen ${screen} Tally ${address}`
			definitions[`screen_${screen}_tally_${address}_label`] = { name: `${name} Label` }
			for (const [field, fieldName] of V5_FIELDS) {
				definitions[`screen_${screen}_tally_${address}_${field}`] = { name: `${name} ${fieldName}` }
			}
		}
	} else {
		for (const address of sortedAddresses(self.displays)) {
			definitions[`tally_${address}_label`] = { name: `Tally ${address} Label` }
			for (const [field, name] of TALLY_FIELDS) {
				definitions[`tally_${address}_${field}`] = { name: `Tally ${address} ${name}` }
			}
		}
	}
	self.setVariableDefinitions(definitions)
}

const trueFalse = (on: boolean): TrueFalse => (on ? 'True' : 'False')

/** The variable values for one 3.1 address. PVW and PGM are 1.x's names for tallies 1 and 2 */
function displayValues(address: number, display: Display): Partial<VariablesSchema> {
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
	return values
}

/** The variable values for one 5.0 display, with its tallies in the format given */
function v5DisplayValues(
	{ screen, address }: V5Location,
	display: V5Display,
	format: TallyFormat,
): Partial<VariablesSchema> {
	const values: Partial<VariablesSchema> = {}
	values[`screen_${screen}_tally_${address}_label`] = display.label
	values[`screen_${screen}_tally_${address}_text_tally`] = formatTally(display.textTally, format)
	values[`screen_${screen}_tally_${address}_rh_tally`] = formatTally(display.rhTally, format)
	values[`screen_${screen}_tally_${address}_lh_tally`] = formatTally(display.lhTally, format)
	values[`screen_${screen}_tally_${address}_brightness`] = display.brightness
	return values
}

function setValues(self: ModuleInstance, values: Partial<VariablesSchema>): void {
	if (Object.keys(values).length > 0) self.setVariableValues(values)
}

/** Sets the variables of the 3.1 addresses given */
export function setV31Values(self: ModuleInstance, addresses: Iterable<number>): void {
	const values: Partial<VariablesSchema> = {}
	for (const address of addresses) {
		const display = self.displays.get(address)
		if (display) Object.assign(values, displayValues(address, display))
	}
	setValues(self, values)
}

/** Sets the variables of the 5.0 displays given */
export function setV5Values(self: ModuleInstance, locations: Iterable<V5Location>): void {
	const values: Partial<VariablesSchema> = {}
	for (const location of locations) {
		const display = self.screens.get(location.screen)?.get(location.address)
		if (display) Object.assign(values, v5DisplayValues(location, display, self.config.tallyFormat))
	}
	setValues(self, values)
}

/** Sets the last message variables, if there has been one */
export function setLastMessageValues(self: ModuleInstance): void {
	if (!self.lastMessage) return
	const { time, host, message } = self.lastMessage
	self.setVariableValues({
		last_message_timestamp: time.toISOString(),
		last_message_host: host,
		last_message_data:
			'screen' in message
				? tallyDataV5Of(message, message, self.config.tallyFormat)
				: tallyDataOf(message.address, message),
	})
}

/** Sets the last message variables, and those of every display received in the protocol selected */
export function UpdateVariableValues(self: ModuleInstance): void {
	setLastMessageValues(self)
	if (self.config.protocol === 'tsl5.0') setV5Values(self, sortedLocations(self.screens))
	else setV31Values(self, self.displays.keys())
}
