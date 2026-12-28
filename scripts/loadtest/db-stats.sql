-- Database-side time per hot call (pg_stat_statements, cumulative since its last reset). Run before and after
-- a load-test run and compare: calls, total_ms and mean_ms per function or errands read.
select coalesce(substring(query from '"public"\."([a-z_0-9]+)"\('),
                case when query like '%FROM "public"."errands"%' then 'errands read' end) as call,
       sum(calls) as calls, round(sum(total_exec_time)::numeric) as total_ms,
       round((sum(total_exec_time) / nullif(sum(calls), 0))::numeric, 2) as mean_ms,
       round(max(max_exec_time)::numeric) as max_ms
from extensions.pg_stat_statements
where query ~ '"public"\."(rider_update_location|nearby_riders_preview|rider_open_offers|quote_delivery|create_errand_v2|customer_match_riders|customer_cancel_errand)"\(|FROM "public"\."errands"'
group by 1 order by 1;
