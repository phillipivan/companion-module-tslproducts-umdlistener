import { describe, expect, it } from 'vitest'
import { isAllowed, normaliseAddress, parseAllowedHosts } from '../hosts.js'

describe('parseAllowedHosts', () => {
	it('reads addresses separated by commas or spaces', () => {
		expect(parseAllowedHosts(' 10.0.0.1, 10.0.0.2  10.0.0.3,,').hosts).toEqual(
			new Set(['10.0.0.1', '10.0.0.2', '10.0.0.3']),
		)
	})

	it('returns hostnames and anything else not an address as invalid', () => {
		expect(parseAllowedHosts('10.0.0.1, switcher.local, 10.0.0.300').invalid).toEqual(['switcher.local', '10.0.0.300'])
	})

	it('reads an empty or missing field as accepting any sender', () => {
		expect(parseAllowedHosts('').hosts.size).toBe(0)
		expect(parseAllowedHosts(undefined).hosts.size).toBe(0)
	})

	it('takes IPv6 addresses', () => {
		expect(parseAllowedHosts('FE80::1').hosts).toEqual(new Set(['fe80::1']))
	})
})

describe('isAllowed', () => {
	it('accepts any sender when no hosts are given', () => {
		expect(isAllowed(new Set(), '192.168.1.5')).toBe(true)
	})

	it('accepts only the hosts given', () => {
		const { hosts } = parseAllowedHosts('192.168.1.5')
		expect(isAllowed(hosts, '192.168.1.5')).toBe(true)
		expect(isAllowed(hosts, '192.168.1.6')).toBe(false)
		expect(isAllowed(hosts, undefined)).toBe(false)
	})

	it('matches an IPv4 address as a dual-stack TCP server reports it', () => {
		expect(isAllowed(parseAllowedHosts('192.168.1.5').hosts, '::ffff:192.168.1.5')).toBe(true)
		expect(normaliseAddress('::FFFF:10.0.0.1')).toBe('10.0.0.1')
	})
})
