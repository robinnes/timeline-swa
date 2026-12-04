const { app } = require('@azure/functions');
const { BlobServiceClient } = require('@azure/storage-blob');

const {
  json,
  unauthorized,
  serverError,
  getRawUserId,
  requireUsernameFolderKey,
  privatePrefixForUsername,
  publicPrefixForUsername
} = require('../utils');

app.http('listTimelines', {
  methods: ['GET'],
  authLevel: 'anonymous',

  handler: async (request, context) => {
    try {
      const conn = process.env.TIMELINE_STORAGE_CONN;
      const containerName = process.env.TIMELINE_STORAGE_CONTAINER;

      const url = new URL(request.url);
      const isPublic = url.searchParams.has('public');

      let usernameKey = null;

      // Resolve the username for authenticated users.
      // Anonymous users may still browse searchable public timelines.
      if (getRawUserId(request)) {
        try {
          usernameKey = await requireUsernameFolderKey(request);
        } catch (e) {
          if (!isPublic) {
            return unauthorized(e.message);
          }

          // Public browsing remains available if username
          // resolution fails, but unlisted timelines are hidden.
          context.log.warn('Unable to resolve username', e);
        }
      }

      // Private timelines require authentication.
      if (!isPublic && !usernameKey) {
        return unauthorized();
      }

      const prefix = isPublic
        ? 'public/'
        : privatePrefixForUsername(usernameKey);

      const ownerPrefix = usernameKey
        ? publicPrefixForUsername(usernameKey)
        : null;

      const max = clampInt(
        url.searchParams.get('max'),
        1,
        10000,
        5000
      );

      const blobServiceClient =
        BlobServiceClient.fromConnectionString(conn);

      const containerClient =
        blobServiceClient.getContainerClient(containerName);

      const results = [];

      if (isPublic) {

        // Enumerate the username folders within public/.
        for await (const entry of
          containerClient.listBlobsByHierarchy('/', {
            prefix
          })
        ) {
          if (entry.kind !== 'prefix') continue;

          const userPrefix = entry.name;
          const isOwner = userPrefix === ownerPrefix;

          // Enumerate timeline files directly within this user's
          // public folder, without traversing image subfolders.
          for await (const blob of
            containerClient.listBlobsByHierarchy('/', {
              prefix: userPrefix,
              includeMetadata: true
            })
          ) {
            if (blob.kind !== 'blob') continue;
            if (!isTimelineFile(blob.name)) continue;

            // Existing publications without this metadata
            // are considered searchable.
            const searchable =
              blob.metadata?.searchable !== 'false';

            // Unlisted timelines are visible only to their owner.
            if (!searchable && !isOwner) continue;

            results.push({
              ...createTimelineEntry(blob, prefix),
              searchable
            });
          }
        }

      } else {

        // Enumerate private timeline files without traversing
        // their image subfolders.
        for await (const blob of
          containerClient.listBlobsByHierarchy('/', {
            prefix
          })
        ) {
          if (blob.kind !== 'blob') continue;
          if (!isTimelineFile(blob.name)) continue;

          results.push(createTimelineEntry(blob, prefix));
        }
      }

      // Sort newest-first by lastModified (nulls last).
      results.sort((a, b) => {
        const at = a.lastModified
          ? Date.parse(a.lastModified)
          : -Infinity;

        const bt = b.lastModified
          ? Date.parse(b.lastModified)
          : -Infinity;

        return bt - at;
      });

      // Apply the result limit after filtering and sorting.
      return json(200, {
        prefix,
        items: results.slice(0, max)
      });

    } catch (err) {
      context.log.error('Error listing user timelines', err);
      return serverError('Failed to list timelines', err);
    }
  }
});


/***************** Timeline listing helpers ******************/

function isTimelineFile(name) {
  const lowerName = name.toLowerCase();

  return lowerName.endsWith('.json') ||
         lowerName.endsWith('.json.gz');
}


function createTimelineEntry(blob, prefix) {
  return {
    name: blob.name.slice(prefix.length),

    lastModified: blob.properties?.lastModified
      ? new Date(blob.properties.lastModified).toISOString()
      : null,

    size: typeof blob.properties?.contentLength === 'number'
      ? blob.properties.contentLength
      : null
  };
}


function clampInt(value, min, max, defaultValue) {
  const n = Number.parseInt(value, 10);

  if (Number.isNaN(n)) return defaultValue;
  if (n < min) return min;
  if (n > max) return max;

  return n;
}