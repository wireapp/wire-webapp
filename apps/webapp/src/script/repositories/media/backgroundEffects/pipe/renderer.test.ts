/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see http://www.gnu.org/licenses/.
 *
 */

import {afterEach, describe, expect, it, vi} from 'vitest';

import {noop} from 'noop-esm';

import {WebGLRenderer} from './renderer';

describe('WebGL failure diagnostics', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    {
      shaderCompiled: false,
      message: 'Shader compile error:',
      attribute: 'shaderLog',
      failure: 'Failed to compile shader',
    },
    {shaderCompiled: true, message: 'Program link error:', attribute: 'programLog', failure: 'Link fail'},
  ])('keeps $message details in console text and attributes', options => {
    const {shaderCompiled, message, attribute, failure} = options;
    const diagnosticMessage = 'Graphics driver diagnostic';
    const consoleError = vi.spyOn(console, 'error');
    const graphicsContext = {
      createShader: vi.fn().mockReturnValue({}),
      shaderSource: noop,
      compileShader: noop,
      getShaderParameter: vi.fn().mockReturnValue(shaderCompiled),
      getShaderInfoLog: vi.fn().mockReturnValue(diagnosticMessage),
      deleteShader: noop,
      createProgram: vi.fn().mockReturnValue({}),
      attachShader: noop,
      linkProgram: noop,
      getProgramParameter: vi.fn().mockReturnValue(false),
      getProgramInfoLog: vi.fn().mockReturnValue(diagnosticMessage),
      deleteProgram: noop,
    };
    const canvas = {
      getContext: vi.fn().mockReturnValue(graphicsContext),
    } as unknown as OffscreenCanvas;

    expect(() => {
      return new WebGLRenderer(canvas);
    }).toThrow(failure);
    expect(consoleError).toHaveBeenCalledWith('[WebGLRenderer]', `${message} ${diagnosticMessage}`, {
      [attribute]: diagnosticMessage,
    });
  });
});
