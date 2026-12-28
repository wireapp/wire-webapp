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

import {Router} from 'express';
import {StatusCodes} from 'http-status-codes';

export function createCellsDownloadFallbackRoute(): Router {
  const router = Router();

  // If the download worker does not handle the request, keep the browser on the current page.
  router.get('/worker/cells-download/download/:id', (_request, response) => {
    response.removeHeader('Expires');
    response.set('Cache-Control', 'no-store');
    response.set('X-Wire-Cells-Download', '1');
    response.status(StatusCodes.NO_CONTENT).end();
  });

  return router;
}
