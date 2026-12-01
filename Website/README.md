# Careway on GitHub Pages

This repository hosts the synthetic classroom demo. Start with the patient Maya Lin, then switch to Dr. Lin Wei, admin or manager. Browser storage keeps changes in each visitor's browser. Use fictional information only.

1. Create a GitHub repository with main as its default branch. Upload the extracted contents at the repository root, including .github/workflows/pages.yml. If your file picker hides .github, use GitHub Desktop to commit the entire extracted folder.
2. Open Settings → Pages → Build and deployment → Source and select GitHub Actions.
3. Open Actions → Publish Careway demo → Run workflow. Later pushes to main rebuild automatically. Open the URL shown in the successful deployment.
4. Check Patient → Maya Lin → Medical records and Manager → Database → Open full ER diagram.

For local development, use Node 22, npm ci, then npx next dev. The authenticated portal and database API have separate hosting requirements; their code is in the full source package.
