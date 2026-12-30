-- First version of the second step, with only the authenticator app. Replaced by phone_step.
create policy "two steps" on public.companies as restrictive for all to authenticated using ((select auth.jwt() ->> 'aal') = 'aal2') with check ((select auth.jwt() ->> 'aal') = 'aal2');
create policy "two steps" on public.vehicles as restrictive for all to authenticated using ((select auth.jwt() ->> 'aal') = 'aal2') with check ((select auth.jwt() ->> 'aal') = 'aal2');
create policy "two steps" on public.drivers as restrictive for all to authenticated using ((select auth.jwt() ->> 'aal') = 'aal2') with check ((select auth.jwt() ->> 'aal') = 'aal2');
