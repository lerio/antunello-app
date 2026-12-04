import { useState, useRef, useEffect } from 'react'
import { ChevronDown, Check } from 'lucide-react'
import { getCategoryIcon } from '@/types/category-icons'

interface Option {
  value: string
  label: string
  isMainCategory?: boolean
}

interface CategorySelectProps {
  readonly options: Option[]
  readonly value: string
  readonly onChange: (value: string) => void
  readonly placeholder: string
  readonly disabled?: boolean
  readonly className?: string
  /** Shows a search field at the top of the open list that filters options by label. */
  readonly searchable?: boolean
}

export function CategorySelect({
  options,
  value,
  onChange,
  placeholder,
  disabled = false,
  className = "",
  searchable = false
}: CategorySelectProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [search, setSearch] = useState('')
  const dropdownRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  const selectedOption = options.find(option => option.value === value)
  const term = search.trim().toLowerCase()
  const visibleOptions = term
    ? options.filter(option => option.label.toLowerCase().includes(term))
    : options

  // Start each opening with an empty search.
  useEffect(() => {
    if (!isOpen) setSearch('')
  }, [isOpen])

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const handleSelect = (optionValue: string) => {
    onChange(optionValue)
    setIsOpen(false)
  }

  const toggleOpen = () => {
    if (!disabled) {
      setIsOpen(!isOpen)
    }
  }

  const renderSelectedValue = () => {
    if (!selectedOption) {
      return (
        <span className="text-muted-foreground">
          {placeholder}
        </span>
      )
    }

    const IconComponent = selectedOption.isMainCategory === true ? getCategoryIcon(selectedOption.value) : null

    return (
      <div className="flex items-center">
        {IconComponent && (
          <IconComponent
            size={18}
            className="mr-3 text-muted-foreground flex-shrink-0"
          />
        )}
        <span className="truncate">{selectedOption.label}</span>
      </div>
    )
  }

  const renderOption = (option: Option) => {
    const IconComponent = option.isMainCategory === true ? getCategoryIcon(option.value) : null
    const isSelected = option.value === value

    return (
      <button
        key={option.value}
        type="button"
        className={`w-full text-left px-4 py-3 flex items-center hover:bg-accent hover:text-accent-foreground transition-colors ${isSelected ? 'bg-primary/10 text-primary' : 'text-foreground'
          } ${option.isMainCategory === false ? 'pl-12' : ''}`}
        onClick={() => handleSelect(option.value)}
      >
        {IconComponent && (
          <IconComponent
            size={18}
            className={`mr-3 flex-shrink-0 ${isSelected
                ? 'text-primary'
                : 'text-muted-foreground'
              }`}
          />
        )}
        <span className="flex-1 truncate">{option.label}</span>
        {isSelected && (
          <Check
            size={16}
            className="ml-2 text-primary flex-shrink-0"
          />
        )}
      </button>
    )
  }

  return (
    <div ref={dropdownRef} className={`relative ${className}`}>
      <button
        ref={buttonRef}
        type="button"
        className={`w-full px-4 py-3 text-left bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg shadow-sm focus:outline-none text-base ${disabled ? 'opacity-50 cursor-not-allowed bg-muted' : 'cursor-pointer'
          }`}
        onClick={toggleOpen}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
      >
        <div className="flex items-center justify-between">
          <div className="flex-1 min-w-0">
            {renderSelectedValue()}
          </div>
          <ChevronDown
            size={20}
            className={`ml-2 text-muted-foreground transition-transform flex-shrink-0 ${isOpen ? 'transform rotate-180' : ''
              }`}
          />
        </div>
      </button>

      {isOpen && (
        <div className="absolute z-50 w-full mt-1 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 border border-gray-300 dark:border-gray-600 rounded-lg shadow-lg max-h-60 overflow-auto">
          {searchable && (
            <div className="sticky top-0 p-2 bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
              <input
                type="text"
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  // Enter picks the first match instead of submitting the form.
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    if (visibleOptions.length > 0) handleSelect(visibleOptions[0].value)
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    setIsOpen(false)
                  }
                }}
                placeholder="Search"
                aria-label="Search categories"
                autoComplete="off"
                className="w-full px-3 py-2 text-base bg-transparent border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none"
              />
            </div>
          )}
          <div className="py-1">
            {visibleOptions.map(renderOption)}
            {visibleOptions.length === 0 && (
              <div className="px-4 py-3 text-sm text-muted-foreground">No matches</div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}