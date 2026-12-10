import { V5_BROADCAST, type DisplayMessage, type Tallies, type V5Control } from './tsl.js'

/** The last state received for an address */
export type Display = {
	/** With the label filter applied */
	label: string
	tallies: Tallies
	/** Set once a 5.0 message has been received for the address */
	v5?: V5Control
}

export type Displays = Map<number, Display>

/** The addresses a batch of messages touched */
export type DisplayChanges = {
	/** Addresses received for the first time */
	added: Set<number>
	/** Addresses whose state differs from before, the added ones included */
	changed: Set<number>
}

/** The label with every occurrence of the filter removed */
export function filterLabel(label: string, filter: string): string {
	return filter ? label.replaceAll(filter, '').trim() : label
}

function sameV5(a: V5Control | undefined, b: V5Control | undefined): boolean {
	if (a === undefined || b === undefined) return a === b
	return (
		a.rhTally === b.rhTally &&
		a.textTally === b.textTally &&
		a.lhTally === b.lhTally &&
		a.brightness === b.brightness &&
		a.reserved === b.reserved &&
		a.controlData === b.controlData
	)
}

function sameDisplay(a: Display, b: Display): boolean {
	return a.label === b.label && a.tallies.every((on, i) => on === b.tallies[i]) && sameV5(a.v5, b.v5)
}

/**
 * Stores each message's state against its address. A 5.0 message to the broadcast index sets every address already
 * known, and adds none.
 */
export function applyMessages(displays: Displays, messages: DisplayMessage[], filter: string): DisplayChanges {
	const changes: DisplayChanges = { added: new Set(), changed: new Set() }
	const set = (address: number, message: DisplayMessage): void => {
		const next: Display = { label: filterLabel(message.label, filter), tallies: message.tallies, v5: message.v5 }
		const previous = displays.get(address)
		if (previous && sameDisplay(previous, next)) return
		if (!previous) changes.added.add(address)
		changes.changed.add(address)
		displays.set(address, next)
	}
	for (const message of messages) {
		if (message.v5 && message.address === V5_BROADCAST) {
			for (const address of displays.keys()) set(address, message)
		} else {
			set(message.address, message)
		}
	}
	return changes
}

/** The addresses known, lowest first */
export function sortedAddresses(displays: Displays): number[] {
	return [...displays.keys()].sort((a, b) => a - b)
}
