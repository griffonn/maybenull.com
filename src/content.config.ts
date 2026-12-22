import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { BUILDINGS } from './set/names.js';

const posts = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/posts' }),
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    date: z.coerce.date(),
    draft: z.boolean().default(false),
    /** The post's building in empire mode. Left out, it gets a spare one. */
    building: z.enum(BUILDINGS).optional(),
  }),
});

export const collections = { posts };
