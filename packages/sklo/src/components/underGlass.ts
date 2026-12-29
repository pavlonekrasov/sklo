import { createContext } from "react";

/**
 * What a button lies on. Glass never lies on glass, so in a group of a toolbar and on a panel a
 * `GlassButton` leaves the glass to what it is on.
 */
export const UnderGlass = createContext<"toolbar" | "panel" | null>(null);

/** What a button of glass is asked for by the control that it is a part of, if its label is fainter than usual. */
export const AskedContrast = createContext<number | undefined>(undefined);

/** The contrast that text needs of glass, for 4.5:1 to be left where a plate or a fill lies between the two. */
export const UNDER_A_PLATE = 5.6;
export const UNDER_FILLS = 7.2;
