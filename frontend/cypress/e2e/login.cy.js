describe('ChatRaj public entry points', () => {
  it('loads the homepage', () => {
    cy.visit('/');
    cy.contains('ChatRaj').should('be.visible');
  });

  it('loads the login route', () => {
    cy.visit('/login');
    cy.get('input[type="email"]').should('be.visible');
    cy.get('input[type="password"]').should('be.visible');
  });

  it('redirects protected dashboard routes to login', () => {
    cy.visit('/dashboard');
    cy.location('pathname').should('eq', '/login');
  });
});
