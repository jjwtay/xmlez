# @xmlez/adapter-fast-xml-parser

## 0.17.0

### Patch Changes

- @xmlez/adapter@0.17.0

## 0.16.0

### Patch Changes

- 46f95af: `parse` is a little faster: fast-xml-parser no longer makes a string of the path
  for each element and each text, which the adapter never used. Trees and errors
  stay the same.
- Updated dependencies [9242615]
- Updated dependencies [b6befa9]
  - @xmlez/adapter@0.16.0

## 0.15.0

### Patch Changes

- @xmlez/adapter@0.15.0

## 0.14.0

### Patch Changes

- @xmlez/adapter@0.14.0

## 0.13.0

### Patch Changes

- Updated dependencies [e6d6101]
  - @xmlez/adapter@0.13.0

## 0.12.0

### Patch Changes

- Updated dependencies [6ddcacc]
  - @xmlez/adapter@0.12.0

## 0.11.0

### Patch Changes

- Updated dependencies [114262c]
  - @xmlez/adapter@0.11.0

## 0.10.0

### Patch Changes

- 9576920: Elements named `toString`, `hasOwnProperty`, `valueOf`, `__defineGetter__`, `__defineSetter__`, `__lookupGetter__` and `__lookupSetter__` keep their names. They were read as `__toString` and so on, without an error.

  Everything that `parse` cannot read is now an `XmlParseError`, with the original error as `cause`. Some malformed `DOCTYPE`s, elements named `constructor`, `prototype` or `__proto__`, and documents with too many nested elements threw a plain `Error`. Documents with the most nested elements that can be read can now be written too.

- Updated dependencies [867dfcb]
- Updated dependencies [ecf5588]
  - @xmlez/adapter@0.10.0

## 0.9.0

### Patch Changes

- @xmlez/adapter@0.9.0

## 0.8.0

### Patch Changes

- @xmlez/adapter@0.8.0

## 0.7.2

### Patch Changes

- @xmlez/adapter@0.7.2

## 0.7.1

### Patch Changes

- @xmlez/adapter@0.7.1

## 0.7.0

### Patch Changes

- Updated dependencies [5262644]
  - @xmlez/adapter@0.7.0

## 0.6.1

### Patch Changes

- @xmlez/adapter@0.6.1

## 0.6.0

### Patch Changes

- Updated dependencies [b251433]
  - @xmlez/adapter@0.6.0

## 0.5.1

### Patch Changes

- Updated dependencies [d12fede]
  - @xmlez/adapter@0.5.1

## 0.5.0

### Patch Changes

- Updated dependencies [af6e3cb]
- Updated dependencies [b6b11e2]
- Updated dependencies [ab3b7e6]
  - @xmlez/adapter@0.5.0

## 0.4.0

### Patch Changes

- @xmlez/adapter@0.4.0

## 0.3.0

### Patch Changes

- @xmlez/adapter@0.3.0

## 0.2.0

### Patch Changes

- @xmlez/adapter@0.2.0

## 0.1.0

### Minor Changes

- 98ed4bd: First release.

### Patch Changes

- Updated dependencies [98ed4bd]
  - @xmlez/adapter@0.1.0
