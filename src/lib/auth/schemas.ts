import { z } from "zod";

export const signInSchema = z.object({
  email: z.email(),
  password: z.string().min(1),
});

export const signUpSchema = z.object({
  restaurantName: z.string().trim().min(2).max(80),
  slug: z
    .string()
    .trim()
    .max(48)
    .regex(/^[a-z0-9-]*$/, "Use lowercase letters, numbers, and hyphens")
    .optional()
    .or(z.literal("")),
  fullName: z.string().trim().min(2).max(80),
  email: z.email(),
  password: z.string().min(8).max(72),
});

/** Invited staff create an account only; the existing restaurant already owns the slug. */
export const invitedSignUpSchema = signUpSchema.omit({
  restaurantName: true,
  slug: true,
});

export const createRestaurantSchema = z.object({
  restaurantName: z.string().trim().min(2).max(80),
  slug: z
    .string()
    .trim()
    .max(48)
    .regex(/^[a-z0-9-]*$/, "Use lowercase letters, numbers, and hyphens")
    .optional()
    .or(z.literal("")),
});

export type SignInInput = z.infer<typeof signInSchema>;
export type SignUpInput = z.infer<typeof signUpSchema>;
export type CreateRestaurantInput = z.infer<typeof createRestaurantSchema>;
