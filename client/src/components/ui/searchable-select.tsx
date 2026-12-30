import * as React from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface SearchableSelectOption {
  value: string
  label: string
  disabled?: boolean
  group?: string
}

export interface SearchableSelectProps
  extends React.SelectHTMLAttributes<HTMLSelectElement> {
  options?: SearchableSelectOption[]
  searchPlaceholder?: string
  emptyMessage?: string
  maxRenderedOptions?: number
  'data-box-control'?: boolean | string
}

function extractNodeText(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') {
    return ''
  }
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node)
  }
  if (Array.isArray(node)) {
    return node.map(extractNodeText).join('')
  }
  if (React.isValidElement(node)) {
    const props = node.props as { children?: React.ReactNode }
    return extractNodeText(props.children)
  }
  return ''
}

function parseSelectChildren(
  children: React.ReactNode,
  currentGroup?: string
): SearchableSelectOption[] {
  const options: SearchableSelectOption[] = []

  React.Children.forEach(children, (child) => {
    if (child === null || child === undefined || typeof child === 'boolean') {
      return
    }
    if (Array.isArray(child)) {
      options.push(...parseSelectChildren(child, currentGroup))
      return
    }
    if (!React.isValidElement(child)) {
      return
    }
    if (child.type === React.Fragment) {
      const fragProps = child.props as { children?: React.ReactNode }
      options.push(...parseSelectChildren(fragProps.children, currentGroup))
      return
    }
    if (child.type === 'optgroup') {
      const grpProps = child.props as { label?: string; children?: React.ReactNode }
      options.push(...parseSelectChildren(grpProps.children, grpProps.label || currentGroup))
      return
    }
    if (child.type === 'option') {
      const optProps = child.props as {
        value?: string | number | readonly string[]
        disabled?: boolean
        children?: React.ReactNode
      }
      const label = extractNodeText(optProps.children).replace(/\s+/g, ' ').trim()
      const rawVal =
        optProps.value !== undefined && optProps.value !== null
          ? Array.isArray(optProps.value)
            ? String(optProps.value[0] ?? '')
            : String(optProps.value)
          : label
      options.push({
        value: rawVal,
        label: label || rawVal,
        disabled: Boolean(optProps.disabled),
        group: currentGroup,
      })
      return
    }
    const nestedProps = child.props as { children?: React.ReactNode }
    if (nestedProps && nestedProps.children) {
      options.push(...parseSelectChildren(nestedProps.children, currentGroup))
    }
  })

  return options
}

export const SearchableSelect = React.forwardRef<HTMLSelectElement, SearchableSelectProps>(
  (
    {
      children,
      className,
      value,
      defaultValue,
      onChange,
      onBlur,
      disabled,
      required,
      id,
      name,
      title,
      'aria-label': ariaLabel,
      options: explicitOptions,
      searchPlaceholder = 'Search...',
      emptyMessage = 'No matching options',
      maxRenderedOptions = 100,
      'data-box-control': dataBoxControl,
      ...restProps
    },
    forwardedRef
  ) => {
    const reactId = React.useId()
    const listboxId = `ss-listbox-${reactId.replace(/:/g, '')}`
    const hiddenSelectRef = React.useRef<HTMLSelectElement | null>(null)
    const triggerRef = React.useRef<HTMLButtonElement | null>(null)
    const panelRef = React.useRef<HTMLDivElement | null>(null)
    const searchInputRef = React.useRef<HTMLInputElement | null>(null)
    const listContainerRef = React.useRef<HTMLDivElement | null>(null)

    const options = React.useMemo(
      () => explicitOptions ?? parseSelectChildren(children),
      [explicitOptions, children]
    )

    const isControlled = value !== undefined
    const [uncontrolledValue, setUncontrolledValue] = React.useState<string>(() => {
      if (defaultValue !== undefined && defaultValue !== null) {
        return String(defaultValue)
      }
      return options[0]?.value ?? ''
    })

    const mergedRef = React.useCallback(
      (node: HTMLSelectElement | null) => {
        hiddenSelectRef.current = node
        if (typeof forwardedRef === 'function') {
          forwardedRef(node)
        } else if (forwardedRef) {
          forwardedRef.current = node
        }
      },
      [forwardedRef]
    )

    // Keep uncontrolled wrapper synced if native select value is updated imperatively (e.g. react-hook-form reset)
    React.useLayoutEffect(() => {
      if (!isControlled && hiddenSelectRef.current) {
        const domVal = hiddenSelectRef.current.value
        if (domVal !== uncontrolledValue) {
          setUncontrolledValue(domVal)
        }
      }
    })

    const currentValue = isControlled
      ? value === null
        ? ''
        : Array.isArray(value)
          ? String(value[0] ?? '')
          : String(value)
      : uncontrolledValue

    const selectedOption = React.useMemo(() => {
      return options.find((o) => o.value === currentValue) || options[0] || null
    }, [options, currentValue])

    const [open, setOpen] = React.useState(false)
    const [searchQuery, setSearchQuery] = React.useState('')
    const [activeIndex, setActiveIndex] = React.useState(-1)
    const [listMaxHeight, setListMaxHeight] = React.useState<number>(240)
    const [panelStyle, setPanelStyle] = React.useState<React.CSSProperties>({
      position: 'fixed',
      left: 0,
      top: 0,
      visibility: 'hidden',
      zIndex: 9999,
    })

    const filteredOptions = React.useMemo(() => {
      if (!open) return []
      const q = searchQuery.trim().toLowerCase()
      if (!q) return options
      return options.filter(
        (opt) =>
          opt.label.toLowerCase().includes(q) ||
          (opt.group ? opt.group.toLowerCase().includes(q) : false)
      )
    }, [open, options, searchQuery])

    const visibleOptions = React.useMemo(() => {
      if (!open) return []
      if (filteredOptions.length <= maxRenderedOptions) return filteredOptions
      return filteredOptions.slice(0, maxRenderedOptions)
    }, [open, filteredOptions, maxRenderedOptions])

    const updatePanelPosition = React.useCallback(() => {
      const trigger = triggerRef.current
      const panel = panelRef.current
      if (!trigger || !panel) return

      const tRect = trigger.getBoundingClientRect()
      const cssZoom =
        parseFloat(window.getComputedStyle(document.documentElement).zoom || '1') || 1
      const offsetW = panel.offsetWidth
      const renderedW = panel.getBoundingClientRect().width
      const detectedScale = offsetW > 0 && renderedW > 0 ? renderedW / offsetW : cssZoom
      const scale = detectedScale > 0.25 && detectedScale <= 3 ? detectedScale : 1

      const vw = window.innerWidth
      const vh = window.innerHeight
      const margin = 8
      const desiredWidthPx = Math.min(Math.max(tRect.width, 220), Math.min(440, vw - margin * 2))
      const headerHeightPx = 44 * scale
      const listScrollPx = (listContainerRef.current?.scrollHeight ?? 240) * scale
      // Measure unclamped list scrollHeight so flip decisions never oscillate when listMaxHeight changes
      const naturalPanelHeightPx = Math.min(288 * scale, headerHeightPx + listScrollPx + 12 * scale)

      const spaceBelow = Math.max(0, vh - tRect.bottom - margin)
      const spaceAbove = Math.max(0, tRect.top - margin)
      const openUp = spaceBelow < naturalPanelHeightPx + 4 && spaceAbove > spaceBelow
      const availableDirectionPx = Math.max(120, (openUp ? spaceAbove : spaceBelow) - 4)
      const clampedListHeight = Math.max(
        96,
        Math.min(240, Math.floor((availableDirectionPx - headerHeightPx) / scale))
      )
      setListMaxHeight((prev) => (prev !== clampedListHeight ? clampedListHeight : prev))

      const effectivePanelHeightPx = Math.min(
        panel.getBoundingClientRect().height || naturalPanelHeightPx,
        availableDirectionPx
      )
      const rawTop = openUp
        ? Math.max(margin, tRect.top - effectivePanelHeightPx - 4)
        : tRect.bottom + 4

      const rawLeft = Math.min(Math.max(margin, tRect.left), vw - desiredWidthPx - margin)

      const nextLeft = `${Math.round((rawLeft / scale) * 100) / 100}px`
      const nextTop = `${Math.round((rawTop / scale) * 100) / 100}px`
      const nextMinWidth = `${Math.round((desiredWidthPx / scale) * 100) / 100}px`
      const nextMaxWidth = `${Math.round((Math.min(440, vw - margin * 2) / scale) * 100) / 100}px`

      setPanelStyle((prev) => {
        if (
          prev.position === 'fixed' &&
          prev.left === nextLeft &&
          prev.top === nextTop &&
          prev.minWidth === nextMinWidth &&
          prev.maxWidth === nextMaxWidth &&
          prev.visibility === 'visible' &&
          prev.zIndex === 9999
        ) {
          return prev
        }
        return {
          position: 'fixed',
          left: nextLeft,
          top: nextTop,
          minWidth: nextMinWidth,
          maxWidth: nextMaxWidth,
          visibility: 'visible',
          zIndex: 9999,
        }
      })
    }, [])

    const closeDropdown = React.useCallback(
      (restoreFocus = false) => {
        setOpen(false)
        setSearchQuery('')
        setActiveIndex(-1)
        if (restoreFocus) {
          requestAnimationFrame(() => triggerRef.current?.focus())
        }
      },
      []
    )

    React.useLayoutEffect(() => {
      if (!open) return
      updatePanelPosition()
      const raf = requestAnimationFrame(updatePanelPosition)
      return () => cancelAnimationFrame(raf)
    }, [open, visibleOptions.length, listMaxHeight, updatePanelPosition])

    React.useEffect(() => {
      if (!open) return

      const idx = filteredOptions.findIndex((o) => o.value === currentValue && !o.disabled)
      setActiveIndex(idx >= 0 ? idx : filteredOptions.findIndex((o) => !o.disabled))

      const focusRaf = requestAnimationFrame(() => {
        searchInputRef.current?.focus()
        if (idx >= 0 && listContainerRef.current) {
          const itemEl = listContainerRef.current.querySelector<HTMLElement>(
            `[data-opt-index="${idx}"]`
          )
          itemEl?.scrollIntoView({ block: 'nearest' })
        }
      })

      const handleOutsideMouseDown = (e: MouseEvent) => {
        const target = e.target as Node | null
        if (
          triggerRef.current?.contains(target) ||
          panelRef.current?.contains(target)
        ) {
          return
        }
        closeDropdown(false)
      }

      const handleScroll = (e: Event) => {
        if (panelRef.current && e.target instanceof Node && panelRef.current.contains(e.target)) {
          return
        }
        updatePanelPosition()
      }

      const handleResize = () => updatePanelPosition()

      const handleGlobalKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          closeDropdown(true)
        }
      }

      document.addEventListener('mousedown', handleOutsideMouseDown)
      window.addEventListener('scroll', handleScroll, true)
      window.addEventListener('resize', handleResize)
      window.addEventListener('keydown', handleGlobalKeyDown, true)

      return () => {
        cancelAnimationFrame(focusRaf)
        document.removeEventListener('mousedown', handleOutsideMouseDown)
        window.removeEventListener('scroll', handleScroll, true)
        window.removeEventListener('resize', handleResize)
        window.removeEventListener('keydown', handleGlobalKeyDown, true)
      }
    }, [open, updatePanelPosition, closeDropdown])

    // Keep activeIndex in bounds whenever filter changes
    React.useEffect(() => {
      if (!open) return
      setActiveIndex((prev) => {
        if (visibleOptions.length === 0) return -1
        if (prev >= 0 && prev < visibleOptions.length && !visibleOptions[prev].disabled) {
          return prev
        }
        return visibleOptions.findIndex((o) => !o.disabled)
      })
    }, [open, visibleOptions])

    const commitSelection = (opt: SearchableSelectOption) => {
      if (opt.disabled) return
      const el = hiddenSelectRef.current
      if (!isControlled) {
        setUncontrolledValue(opt.value)
      }
      if (el) {
        let hasOpt = false
        for (let i = 0; i < el.options.length; i++) {
          if (el.options[i].value === opt.value) {
            hasOpt = true
            break
          }
        }
        if (!hasOpt) {
          el.add(new Option(opt.label, opt.value, true, true))
        }
        el.value = opt.value
        const syntheticEvent = {
          target: el,
          currentTarget: el,
          type: 'change',
          bubbles: true,
          preventDefault: () => {},
          stopPropagation: () => {},
          persist: () => {},
        } as unknown as React.ChangeEvent<HTMLSelectElement>
        onChange?.(syntheticEvent)
      }
      closeDropdown(true)
    }

    const moveActiveIndex = (step: 1 | -1) => {
      if (visibleOptions.length === 0) return
      let next = activeIndex
      for (let attempts = 0; attempts < visibleOptions.length; attempts++) {
        next = (next + step + visibleOptions.length) % visibleOptions.length
        if (!visibleOptions[next].disabled) {
          setActiveIndex(next)
          const itemEl = listContainerRef.current?.querySelector<HTMLElement>(
            `[data-opt-index="${next}"]`
          )
          itemEl?.scrollIntoView({ block: 'nearest' })
          break
        }
      }
    }

    const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (disabled) return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        setOpen((prev) => !prev)
      }
    }

    const handlePanelKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        moveActiveIndex(1)
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        moveActiveIndex(-1)
      } else if (e.key === 'Enter') {
        e.preventDefault()
        if (activeIndex >= 0 && visibleOptions[activeIndex]) {
          commitSelection(visibleOptions[activeIndex])
        }
      } else if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        closeDropdown(true)
      } else if (e.key === 'Tab') {
        closeDropdown(false)
      }
    }

    const isDarkTrigger = Boolean(className && /\bbg-slate-800\b|\bbg-zinc-900\b/.test(className))

    // Group options while keeping flat index for keyboard navigation
    let lastRenderedGroup: string | undefined

    return (
      <>
        <select
          ref={mergedRef}
          name={name}
          value={isControlled ? currentValue : undefined}
          defaultValue={!isControlled ? uncontrolledValue : undefined}
          disabled={disabled}
          required={required}
          onChange={(e) => {
            if (!isControlled) setUncontrolledValue(e.target.value)
            onChange?.(e)
          }}
          onBlur={onBlur}
          data-box-control="true"
          aria-hidden="true"
          tabIndex={-1}
          className="hidden"
          {...restProps}
        >
          {selectedOption ? (
            <option value={selectedOption.value}>{selectedOption.label}</option>
          ) : (
            <option value={currentValue}>{currentValue}</option>
          )}
        </select>

        <button
          ref={triggerRef}
          type="button"
          id={id}
          disabled={disabled}
          title={title || selectedOption?.label}
          aria-label={ariaLabel}
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          data-box-control={dataBoxControl}
          onClick={() => !disabled && setOpen((prev) => !prev)}
          onKeyDown={handleTriggerKeyDown}
          onBlur={() => {
            if (!open && hiddenSelectRef.current && onBlur) {
              const blurEvent = {
                target: hiddenSelectRef.current,
                currentTarget: hiddenSelectRef.current,
                type: 'blur',
              } as unknown as React.FocusEvent<HTMLSelectElement>
              onBlur(blurEvent)
            }
          }}
          className={cn(
            'searchable-select-trigger flex h-8 w-full items-center justify-between gap-1.5 px-1 py-1 text-left text-xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed min-w-0',
            !isDarkTrigger && 'text-zinc-800',
            open && (isDarkTrigger ? 'border-white' : 'border-zinc-900'),
            className
          )}
        >
          <span className="truncate flex-1 min-w-0">
            {selectedOption?.label ?? 'Select...'}
          </span>
          <ChevronDown
            className={cn(
              'w-3.5 h-3.5 shrink-0 transition-transform duration-150',
              isDarkTrigger ? 'text-slate-300' : 'text-zinc-500',
              open && 'rotate-180'
            )}
          />
        </button>

        {open &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              ref={panelRef}
              data-select-portal="true"
              style={panelStyle}
              onKeyDown={handlePanelKeyDown}
              className="rounded-lg border border-zinc-200 bg-white text-zinc-900 shadow-2xl overflow-hidden"
            >
              {/* Search Header */}
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 border-b border-zinc-100 bg-zinc-50/80">
                <Search className="w-3.5 h-3.5 text-zinc-400 shrink-0 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  aria-label="Filter dropdown options"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  className="w-full h-6 text-xs bg-transparent text-zinc-900 placeholder:text-zinc-400 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('')
                      searchInputRef.current?.focus()
                    }}
                    aria-label="Clear search"
                    className="p-0.5 rounded text-zinc-400 hover:text-zinc-700 hover:bg-zinc-200/70 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {/* Filtered Options List */}
              <div
                ref={listContainerRef}
                id={listboxId}
                role="listbox"
                aria-label={ariaLabel || 'Options'}
                style={{ maxHeight: `${listMaxHeight}px` }}
                className="overflow-y-auto p-1 space-y-0.5"
              >
                {visibleOptions.length === 0 ? (
                  <div className="py-4 px-2 text-center text-[11px] text-zinc-400">
                    {emptyMessage}
                  </div>
                ) : (
                  <>
                    {visibleOptions.map((opt, idx) => {
                      const isSelected = opt.value === currentValue
                      const isActive = idx === activeIndex
                      const showGroupHeader = Boolean(opt.group && opt.group !== lastRenderedGroup)
                      if (opt.group) {
                        lastRenderedGroup = opt.group
                      }

                      return (
                        <React.Fragment key={`${opt.value}-${idx}`}>
                          {showGroupHeader && (
                            <div className="px-2 pt-1.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 select-none">
                              {opt.group}
                            </div>
                          )}
                          <button
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            disabled={opt.disabled}
                            data-opt-index={idx}
                            onMouseEnter={() => !opt.disabled && setActiveIndex(idx)}
                            onClick={() => commitSelection(opt)}
                            className={cn(
                              'w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-xs text-left transition-colors',
                              opt.disabled
                                ? 'opacity-45 cursor-not-allowed text-zinc-400'
                                : 'cursor-pointer',
                              isSelected
                                ? 'bg-zinc-900 text-white font-medium'
                                : isActive
                                  ? 'bg-zinc-100 text-zinc-900'
                                  : 'text-zinc-700 hover:bg-zinc-100'
                            )}
                          >
                            <span className="truncate">{opt.label}</span>
                            {isSelected && <Check className="w-3.5 h-3.5 shrink-0 text-white" />}
                          </button>
                        </React.Fragment>
                      )
                    })}
                    {filteredOptions.length > maxRenderedOptions && (
                      <div className="px-2 py-1.5 text-[10px] text-center text-zinc-400 border-t border-zinc-100">
                        Showing {maxRenderedOptions} of {filteredOptions.length} matches — type to refine
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>,
            triggerRef.current?.closest('dialog[open]') ?? document.body
          )}
      </>
    )
  }
)

SearchableSelect.displayName = 'SearchableSelect'

export const Select = SearchableSelect
