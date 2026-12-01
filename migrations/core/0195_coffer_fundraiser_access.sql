ALTER TABLE cf_team_access ADD COLUMN fundraiser INTEGER NOT NULL DEFAULT 0
 CHECK(fundraiser IN (0,1) AND (fundraiser=0 OR read_only=0));

CREATE TABLE cf_team_access_portfolios (
 operator_id TEXT NOT NULL REFERENCES cf_team_access(operator_id) ON DELETE CASCADE,
 portfolio_id TEXT NOT NULL REFERENCES cf_portfolios(id) ON DELETE CASCADE,
 PRIMARY KEY(operator_id,portfolio_id)
);

CREATE INDEX cf_team_access_portfolios_portfolio ON cf_team_access_portfolios(portfolio_id);
