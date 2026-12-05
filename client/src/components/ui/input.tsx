import * as React from 'react'
import { cn } from '@/lib/utils'

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  error?: string
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, error, ...props }, ref) => {
    return (
      <div className="w-full">
        <input
          type={type}
          className={cn(
            'flex h-8 w-full rounded-none border-0 border-b border-zinc-300 bg-transparent px-1 py-1 text-xs placeholder:text-zinc-400 focus:outline-hidden focus:border-zinc-900 focus:ring-0 disabled:cursor-not-allowed disabled:opacity-50 transition-colors',
            error && 'border-rose-500 focus:border-rose-600',
            className
          )}
          ref={ref}
          {...props}
        />
        {error && <p className="mt-1 text-[11px] text-rose-600">{error}</p>}
      </div>
    )
  }
)
Input.displayName = 'Input'
