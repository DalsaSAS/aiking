import React from 'react';
import Svg, { Circle, Path } from 'react-native-svg';

export interface HomeDoodleIconProps {
  size?: number;
}

const DOODLE_BLUE = '#38A8EB';
const DOODLE_BLUE_DEEP = '#2494DC';
const DOODLE_WHITE = '#FFFFFF';
const DOODLE_INK = '#0F172A';
const DOODLE_CRIMSON = '#EC1C3E';

/**
 * Playful hand-drawn heart wrapped with white climbing tape strips ("Preferiti").
 */
export function LikedDoodleIcon({ size = 36 }: HomeDoodleIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      {/* Main blue heart fill */}
      <Path
        d="M24 16.2C20.8 9.6 11.2 8.8 8.3 15.2C5.7 21 9.6 29.8 19.5 38.4C20.9 39.6 22.7 39.7 24.2 38.5C33.4 31.4 40.9 24.2 39.4 16.8C38.1 10.5 28.9 9.8 24 16.2Z"
        fill={DOODLE_BLUE}
      />

      {/* Lower-left white climbing-tape wrap */}
      <Path
        d="M7.6 19.6L28.8 34.4C27.2 35.9 25.6 37.3 24.2 38.5C22.7 39.7 20.9 39.6 19.5 38.4C12.2 32.1 8.4 25.7 7.6 19.6Z"
        fill={DOODLE_WHITE}
      />

      {/* Upper-right white climbing-tape wrap */}
      <Path
        d="M24.8 15.2C26.7 13.1 29.5 11.7 32.4 11.6L37.4 25.1C36.1 27.1 34.4 29.1 32.5 31.1L24.8 15.2Z"
        fill={DOODLE_WHITE}
      />

      {/* Tape edge & overlap ink lines */}
      <Path
        d="M8.1 20.1L28.6 34.3"
        stroke={DOODLE_INK}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M10.4 27.5L26.2 36.2"
        stroke={DOODLE_INK}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M24.9 15.3L32.4 31"
        stroke={DOODLE_INK}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M28.8 12.6L35.2 28.1"
        stroke={DOODLE_INK}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M32.4 11.8L37.4 25"
        stroke={DOODLE_INK}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Bold hand-drawn outer heart outline */}
      <Path
        d="M24 16.2C20.8 9.6 11.2 8.8 8.3 15.2C5.7 21 9.6 29.8 19.5 38.4C20.9 39.6 22.7 39.7 24.2 38.5C33.4 31.4 40.9 24.2 39.4 16.8C38.1 10.5 28.9 9.8 24 16.2Z"
        stroke={DOODLE_INK}
        strokeWidth={2.3}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/**
 * Playful hand-drawn checkmark wrapped with white climbing tape strips ("Chiusi").
 */
export function SentDoodleIcon({ size = 36 }: HomeDoodleIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      {/* Main blue chunky checkmark body */}
      <Path
        d="M14.2 21.8L20.1 27.9L34.3 11.3C35.9 9.5 38.8 9.5 40.4 11.2C41.9 12.9 41.8 15.5 40.2 17.3L23.4 36.8C21.7 38.8 18.7 38.9 16.8 37L8.1 28.1C6.5 26.4 6.6 23.6 8.3 22C10 20.4 12.6 20.3 14.2 21.8Z"
        fill={DOODLE_BLUE}
      />

      {/* Left short-arm white climbing-tape wrap */}
      <Path
        d="M13.7 21.4L19.1 26.9L13.1 33.2L7.9 27.9L13.7 21.4Z"
        fill={DOODLE_WHITE}
      />

      {/* Right upper-arm white climbing-tape wrap */}
      <Path
        d="M32.4 13.5L38.3 19.4L33.8 24.7L27.9 18.8L32.4 13.5Z"
        fill={DOODLE_WHITE}
      />

      {/* Tape edge & fold ink lines */}
      <Path
        d="M13.7 21.4L7.9 27.9"
        stroke={DOODLE_INK}
        strokeWidth={2}
        strokeLinecap="round"
      />
      <Path
        d="M16.5 24.2L10.6 30.6"
        stroke={DOODLE_INK}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
      <Path
        d="M19.1 26.9L13.1 33.2"
        stroke={DOODLE_INK}
        strokeWidth={2}
        strokeLinecap="round"
      />
      <Path
        d="M32.4 13.5L38.3 19.4"
        stroke={DOODLE_INK}
        strokeWidth={2}
        strokeLinecap="round"
      />
      <Path
        d="M30.2 16.2L36.1 22.1"
        stroke={DOODLE_INK}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
      <Path
        d="M27.9 18.8L33.8 24.7"
        stroke={DOODLE_INK}
        strokeWidth={2}
        strokeLinecap="round"
      />

      {/* Bold outer checkmark ink outline */}
      <Path
        d="M14.2 21.8L20.1 27.9L34.3 11.3C35.9 9.5 38.8 9.5 40.4 11.2C41.9 12.9 41.8 15.5 40.2 17.3L23.4 36.8C21.7 38.8 18.7 38.9 16.8 37L8.1 28.1C6.5 26.4 6.6 23.6 8.3 22C10 20.4 12.6 20.3 14.2 21.8Z"
        stroke={DOODLE_INK}
        strokeWidth={2.3}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/**
 * Playful hand-drawn bookmark/ribbon with a white climbing-tape band across the top ("Liste").
 */
export function ListsDoodleIcon({ size = 36 }: HomeDoodleIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      {/* Main blue bookmark body */}
      <Path
        d="M13.5 11.5C13.6 9.5 15.2 8.5 17.4 8.5C21.6 8.4 26.7 8.4 30.8 8.7C32.9 8.8 34.4 9.8 34.5 11.8C34.8 19.6 34.7 29.8 34.4 38.6C34.3 39.8 33.1 40.3 32.1 39.5L24.8 32.8C24.3 32.3 23.6 32.3 23.1 32.8L15.9 39.5C14.9 40.3 13.6 39.8 13.5 38.6C13.3 29.8 13.2 19.3 13.5 11.5Z"
        fill={DOODLE_BLUE}
      />

      {/* Top white climbing-tape wrap */}
      <Path
        d="M13.5 11.5C13.6 9.5 15.2 8.5 17.4 8.5C21.6 8.4 26.7 8.4 30.8 8.7C32.9 8.8 34.4 9.8 34.5 11.8L34.7 21.6L13.3 20.4L13.5 11.5Z"
        fill={DOODLE_WHITE}
      />

      {/* Hand-drawn tape wrap seams */}
      <Path
        d="M13.5 12.2C20.4 11.9 27.6 13.1 34.5 14.5"
        stroke={DOODLE_INK}
        strokeWidth={1.9}
        strokeLinecap="round"
      />
      <Path
        d="M13.3 18.2C18.5 19.4 23.5 20.4 29 21.2"
        stroke={DOODLE_INK}
        strokeWidth={1.7}
        strokeLinecap="round"
      />
      <Path
        d="M13.3 20.4L34.7 21.6"
        stroke={DOODLE_INK}
        strokeWidth={2.1}
        strokeLinecap="round"
      />

      {/* Bold outer bookmark outline */}
      <Path
        d="M13.5 11.5C13.6 9.5 15.2 8.5 17.4 8.5C21.6 8.4 26.7 8.4 30.8 8.7C32.9 8.8 34.4 9.8 34.5 11.8C34.8 19.6 34.7 29.8 34.4 38.6C34.3 39.8 33.1 40.3 32.1 39.5L24.8 32.8C24.3 32.3 23.6 32.3 23.1 32.8L15.9 39.5C14.9 40.3 13.6 39.8 13.5 38.6C13.3 29.8 13.2 19.3 13.5 11.5Z"
        stroke={DOODLE_INK}
        strokeWidth={2.3}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/**
 * Playful hand-drawn climbing hold with bolt hole and two white start-tape V-strips below ("Creati da me").
 */
export function MyClimbsDoodleIcon({ size = 36 }: HomeDoodleIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      {/* Left white start-tape strip */}
      <Path
        d="M15.4 27.6L8.8 35.8L14.4 39.8L21.3 31.3L15.4 27.6Z"
        fill={DOODLE_WHITE}
        stroke={DOODLE_INK}
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Right white start-tape strip */}
      <Path
        d="M26.5 31.5L26.2 41.2L33.4 41.4L33 31.2L26.5 31.5Z"
        fill={DOODLE_WHITE}
        stroke={DOODLE_INK}
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Main blue climbing hold body */}
      <Path
        d="M12.2 11.4C14.7 8.4 19 9.2 21.5 13.2C23.5 16.4 26.8 18.2 31.8 18.6C36.6 19 39.4 21.8 38.7 26.2C38.1 30.2 33.4 33.6 26.5 33.5C19.5 33.4 13.2 29.6 11.1 23.6C9.6 19.2 10.1 13.9 12.2 11.4Z"
        fill={DOODLE_BLUE}
      />

      {/* Top scooped lip shading for 3D jug feel */}
      <Path
        d="M12.2 11.4C14.7 8.4 19 9.2 21.5 13.2C23.5 16.4 26.8 18.2 31.8 18.6C35.8 18.9 38.3 20.8 38.7 23.9C35.5 22.1 30.8 21.8 25.8 20.7C20.2 19.5 16.8 14.3 11.7 13.9C11.8 12.9 11.9 12 12.2 11.4Z"
        fill={DOODLE_BLUE_DEEP}
      />

      {/* Hold lip contour line */}
      <Path
        d="M11.6 14.1C16.7 14.3 20.1 19.7 25.8 20.9C30.8 22 35.6 22.2 38.5 24.4"
        stroke={DOODLE_INK}
        strokeWidth={2.1}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Center bolt hole */}
      <Circle
        cx="22.5"
        cy="25.6"
        r="2.4"
        fill={DOODLE_CRIMSON}
        stroke={DOODLE_INK}
        strokeWidth={2}
      />

      {/* Bold outer climbing hold ink outline */}
      <Path
        d="M12.2 11.4C14.7 8.4 19 9.2 21.5 13.2C23.5 16.4 26.8 18.2 31.8 18.6C36.6 19 39.4 21.8 38.7 26.2C38.1 30.2 33.4 33.6 26.5 33.5C19.5 33.4 13.2 29.6 11.1 23.6C9.6 19.2 10.1 13.9 12.2 11.4Z"
        stroke={DOODLE_INK}
        strokeWidth={2.3}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
