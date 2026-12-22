/* Keep two 1 KiB sectors free. The WCH writer rounds up and erases an
   extra sector. The setting occupies only the last 256-byte page. */
ASSERT(LOADADDR(.data) + SIZEOF(.data) <= 60K, "SS8812T image overlaps reserved flash")
