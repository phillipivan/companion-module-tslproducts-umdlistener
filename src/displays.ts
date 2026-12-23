import { V5_BROADCAST, type Tallies, type V31Message, type V5Message, type V5Tallies } from './tsl.js'

/** The last state received for a 3.1 address */
export type Display = {
	/** With the label filter applied */
	label: string
	tallies: Tallies
}

/** 3.1 displays, by address */
export type Displays = Map<number, Display>

/** The last state received for a 5.0 display */
export type V5Display = V5Tallies & {
	/** With the label filter applied */
	label: string
}

/**
 * 5.0 displays, by screen and then address, as the protocol has them: a packet names one screen, and each display
 * message in it an address on that screen. The same address on two screens is two displays.
 */
export type Screens = Map<number, Map<number, V5Display>>

export type V5Location = { screen: number; address: number }

/** The addresses a batch of 3.1 messages touched */
export type DisplayChanges = {
	/** Addresses received for the first time */
	added: Set<number>
	/** Addresses whose state differs from before, the added ones included */
	changed: Set<number>
}

/** The displays a batch of 5.0 messages touched */
export type ScreenChanges = {
	/** Whether any display was received for the first time */
	added: boolean
	/** Displays whose state differs from before, the added ones included, by {@link v5Key} */
	changed: Map<number, V5Location>
}

/** One number for a 5.0 display, as both screen and address are 16 bit */
export function v5Key({ screen, address }: V5Location): number {
	return screen * 0x10000 + address
}

/** The label with every occurrence of the filter removed */
export function filterLabel(label: string, filter: string): string {
	return filter ? label.replaceAll(filter, '').trim() : label
}

function sameDisplay(a: Display, b: Display): boolean {
	return a.label === b.label && a.tallies.every((on, i) => on === b.tallies[i])
}

function sameV5Display(a: V5Display, b: V5Display): boolean {
	return (
		a.label === b.label &&
		a.textTally === b.textTally &&
		a.rhTally === b.rhTally &&
		a.lhTally === b.lhTally &&
		a.brightness === b.brightness
	)
}

/** Stores each 3.1 message's state against its address */
export function applyV31(displays: Displays, messages: V31Message[], filter: string): DisplayChanges {
	const changes: DisplayChanges = { added: new Set(), changed: new Set() }
	for (const { address, label, tallies } of messages) {
		const next: Display = { label: filterLabel(label, filter), tallies }
		const previous = displays.get(address)
		if (previous && sameDisplay(previous, next)) continue
		if (!previous) changes.added.add(address)
		changes.changed.add(address)
		displays.set(address, next)
	}
	return changes
}

/**
 * Stores each 5.0 message's state against its screen and address.
 *
 * A message to the broadcast address sets every address already known on its screen, and adds none. One to the
 * broadcast screen sets its address on every screen that has it. It is also kept under the broadcast screen itself, as
 * a sender that uses no other would otherwise never show anything.
 */
export function applyV5(screens: Screens, messages: V5Message[], filter: string): ScreenChanges {
	const changes: ScreenChanges = { added: false, changed: new Map() }
	const set = (location: V5Location, next: V5Display): void => {
		let displays = screens.get(location.screen)
		const previous = displays?.get(location.address)
		if (previous && sameV5Display(previous, next)) return
		if (!previous) changes.added = true
		if (!displays) {
			displays = new Map()
			screens.set(location.screen, displays)
		}
		displays.set(location.address, next)
		changes.changed.set(v5Key(location), location)
	}
	for (const { screen, address, label, ...tallies } of messages) {
		const next: V5Display = { label: filterLabel(label, filter), ...tallies }
		if (address !== V5_BROADCAST) set({ screen, address }, next)
		if (address !== V5_BROADCAST && screen !== V5_BROADCAST) continue
		for (const known of sortedLocations(screens)) {
			const onScreen = screen === V5_BROADCAST || screen === known.screen
			const atAddress = address === V5_BROADCAST || address === known.address
			if (onScreen && atAddress) set(known, next)
		}
	}
	return changes
}

const ascending = (a: number, b: number): number => a - b

/** The 3.1 addresses known, lowest first */
export function sortedAddresses(displays: Displays): number[] {
	return [...displays.keys()].sort(ascending)
}

/** The 5.0 displays known, by screen and then address, lowest first */
export function sortedLocations(screens: Screens): V5Location[] {
	return [...screens.keys()]
		.sort(ascending)
		.flatMap((screen) =>
			[...(screens.get(screen)?.keys() ?? [])].sort(ascending).map((address) => ({ screen, address })),
		)
}
