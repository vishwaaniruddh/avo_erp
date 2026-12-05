import { useMemo, useState } from 'react'

export function useClientPagination<T>(items: T[], initialLimit = 20) {
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(Math.min(20, Math.max(1, initialLimit)))

  const safeLimit = Math.min(20, Math.max(1, limit))
  const totalItems = items.length
  const totalPages = Math.max(1, Math.ceil(totalItems / safeLimit))
  const currentPage = Math.min(Math.max(1, page), totalPages)

  const paginatedItems = useMemo(() => {
    const start = (currentPage - 1) * safeLimit
    return items.slice(start, start + safeLimit)
  }, [items, currentPage, safeLimit])

  const handlePageChange = (nextPage: number) => {
    setPage(Math.min(Math.max(1, nextPage), totalPages))
  }

  const handleLimitChange = (nextLimit: number) => {
    setLimit(Math.min(20, Math.max(1, nextLimit)))
    setPage(1)
  }

  return {
    paginatedItems,
    currentPage,
    totalPages,
    totalItems,
    limit: safeLimit,
    setPage: handlePageChange,
    setLimit: handleLimitChange,
    offset: (currentPage - 1) * safeLimit,
  }
}
