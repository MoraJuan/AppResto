import { createContext, useContext, type ReactNode } from 'react'

const BranchTimeZoneContext = createContext<string | undefined>(undefined)

/** Shares the branch's configured IANA zone with the pages rendered inside the branch workspace. */
export function BranchTimeZoneProvider({ timeZone, children }: { timeZone?: string; children: ReactNode }) {
  return <BranchTimeZoneContext.Provider value={timeZone || undefined}>{children}</BranchTimeZoneContext.Provider>
}

/** The branch's IANA zone, or undefined to use the browser zone. */
export function useBranchTimeZone() {
  return useContext(BranchTimeZoneContext)
}
