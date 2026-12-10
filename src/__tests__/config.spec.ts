import { describe, expect, it } from 'vitest'
import { GetConfigFields, privilegedPortWarningExpression, type HostEnvironment } from '../config.js'

const LINUX_USER: HostEnvironment = { platform: 'linux', uid: 1000, unprivilegedPortStart: 1024 }

describe('privileged port warning', () => {
	it('compares the port with the limit for a user other than root on Linux', () => {
		expect(privilegedPortWarningExpression(LINUX_USER)).toBe('$(options:port) < 1024')
	})

	it('uses the limit the host has set, which Docker lowers to 0', () => {
		expect(privilegedPortWarningExpression({ ...LINUX_USER, unprivilegedPortStart: 80 })).toBe('$(options:port) < 80')
	})

	it('never shows for root, or off Linux', () => {
		expect(privilegedPortWarningExpression({ ...LINUX_USER, uid: 0 })).toBe('false')
		expect(privilegedPortWarningExpression({ platform: 'darwin', uid: 501, unprivilegedPortStart: 1024 })).toBe('false')
		expect(privilegedPortWarningExpression({ platform: 'win32', uid: undefined, unprivilegedPortStart: 1024 })).toBe(
			'false',
		)
	})

	it('sits directly beneath the port field', () => {
		const ids = GetConfigFields(LINUX_USER).map((field) => field.id)
		expect(ids.indexOf('linuxPrivilegedPortWarning')).toBe(ids.indexOf('port') + 1)
	})

	it('builds with the real host', () => {
		expect(GetConfigFields().find((field) => field.id === 'linuxPrivilegedPortWarning')).toBeDefined()
	})
})
