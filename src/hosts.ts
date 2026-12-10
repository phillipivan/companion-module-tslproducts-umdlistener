import net from 'node:net'

/** The senders data is accepted from. Empty accepts any */
export type AllowedHosts = ReadonlySet<string>

/**
 * The IP addresses in the config field, separated by commas or spaces. Hostnames are not looked up, so they are
 * returned as invalid along with anything else that isn't an address.
 */
export function parseAllowedHosts(text: string | undefined): { hosts: AllowedHosts; invalid: string[] } {
	const hosts = new Set<string>()
	const invalid: string[] = []
	for (const entry of (text ?? '').split(/[\s,]+/)) {
		if (!entry) continue
		if (net.isIP(entry)) hosts.add(normaliseAddress(entry))
		else invalid.push(entry)
	}
	return { hosts, invalid }
}

/** An IPv4 address as a dual-stack TCP server reports it, `::ffff:10.0.0.1`, as plain IPv4 */
export function normaliseAddress(address: string): string {
	const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)
	return (mapped ? mapped[1] : address).toLowerCase()
}

export function isAllowed(hosts: AllowedHosts, address: string | undefined): boolean {
	return hosts.size === 0 || (address !== undefined && hosts.has(normaliseAddress(address)))
}
