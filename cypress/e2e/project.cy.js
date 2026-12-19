// Project E2E test
// Unauthenticated visitors must not reach a project workspace.

describe('Project Flow', () => {
  it('redirects unauthenticated visitors from /project to /login', () => {
    cy.visit('/project');
    cy.url().should('include', '/login');
  });

  it('rejects wrong credentials on the login page', () => {
    cy.visit('/login');
    cy.get('input[type=email]').first().type('fake@example.com', { force: true });
    cy.get('input[type=password]').first().type('wrongpass', { force: true });
    cy.get('button[type=submit]').first().click({ force: true });
    cy.contains(/Login failed|Invalid|incorrect|credentials/i, { timeout: 8000 });
    cy.url().should('include', '/login');
  });
});
