import useSWR from 'swr'
import { createClient } from '@/utils/supabase/client'
import { fetchAllBatches } from '@/utils/supabase/fetch-all'

/**
 * The date of the latest transaction in each category, keyed
 * `${type}|${category}`, and in each subcategory, keyed
 * `${type}|${category}|${subcategory}`.
 */
type LastUsed = Record<string, string>

const fetcher = async (): Promise<LastUsed> => {
  const supabase = createClient()

  const rows = await fetchAllBatches<{ main_category: string; sub_category: string | null; type: string; date: string }>(
    (from, to) =>
      supabase
        .from('transactions')
        .select('main_category, sub_category, type, date')
        .order('id')
        .range(from, to)
  )

  const lastUsed: LastUsed = {}
  const bump = (key: string, date: string) => {
    if (!lastUsed[key] || date > lastUsed[key]) lastUsed[key] = date
  }
  for (const row of rows) {
    const key = `${row.type}|${row.main_category}`
    bump(key, row.date)
    if (row.sub_category) bump(`${key}|${row.sub_category}`, row.date)
  }
  return lastUsed
}

/**
 * When each category and subcategory was last used, for ordering pickers by
 * recency. Empty until loaded.
 */
export function useCategoryRecency() {
  const { data } = useSWR('category-recency', fetcher)
  return data ?? {}
}

/**
 * The items sorted most recently used first; items never used keep their
 * original order after the used ones.
 */
export function sortByRecency<T>(items: T[], lastUsed: LastUsed, keyOf: (item: T) => string): T[] {
  return [...items].sort((a, b) => {
    const da = lastUsed[keyOf(a)] ?? ''
    const db = lastUsed[keyOf(b)] ?? ''
    return da < db ? 1 : da > db ? -1 : 0
  })
}
