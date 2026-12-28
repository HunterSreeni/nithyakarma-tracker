import { describe, it, expect } from 'vitest'
import { dropPlaceSearch } from '../sentry'

describe('dropPlaceSearch', () => {
  it('keeps birth-place searches out of crash reports, and nothing else', () => {
    expect(dropPlaceSearch({ category: 'fetch', data: { url: 'https://api.geoapify.com/v1/geocode/autocomplete?text=Nurani' } })).toBeNull()
    const other = { category: 'fetch', data: { url: 'https://example.supabase.co/rest/v1/x' } }
    expect(dropPlaceSearch(other)).toBe(other)
    const click = { category: 'ui.click' }
    expect(dropPlaceSearch(click)).toBe(click)
  })
})
