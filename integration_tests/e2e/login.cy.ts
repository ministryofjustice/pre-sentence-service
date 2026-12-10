import IndexPage from '../pages/index'
import AuthSignInPage from '../pages/authSignIn'
import Page from '../pages/page'

context('SignIn', () => {
  beforeEach(() => {
    cy.task('reset')
    cy.task('stubSignIn')
    cy.task('stubAuthUser')
    cy.task('stubUserAccess')
  })

  it('Unauthenticated user directed to auth', () => {
    cy.visit('/')
    Page.verifyOnPage(AuthSignInPage)
  })

  it('User name visible in header', () => {
    cy.signIn()
    const indexPage = Page.verifyOnPage(IndexPage)
    indexPage.headerUserName().should('contain.text', 'J. Smith')
  })

  it('User can log out', () => {
    cy.signIn()
    const indexPage = Page.verifyOnPage(IndexPage)
    indexPage.signOut().click()
    Page.verifyOnPage(AuthSignInPage)
  })

  it('Sign out link has the expected styles', () => {
    cy.signIn()
    const indexPage = Page.verifyOnPage(IndexPage)

    indexPage
      .signOut()
      .should('have.css', 'color', 'rgb(255, 255, 255)')
      .should('have.css', 'background-color', 'rgba(0, 0, 0, 0)')

    cy.readFile('assets/stylesheets/application.css').should(css => {
      expect(css).to.include('#user-block a[data-qa=signOut]:hover')
      expect(css).to.include('#user-block a[data-qa=signOut]:focus')
      expect(css).to.include('background-color:#fd0')
      expect(css).to.include('color:#0b0c0c')
    })
  })
})
