(function () {
  function $(id) { return document.getElementById(id); }
  function setError(message) { $('error').textContent = message || ''; }
  function go() {
    const next = new URLSearchParams(window.location.search).get('next');
    const target = next === 'wait-compare' ? 'pages/ultrasound/wait-compare/' : 'index.html';
    window.location.replace(DashAuth.rootPath(target));
  }

  async function boot() {
    try {
      if (await DashAuth.isAuthenticated()) {
        go();
        return;
      }
    } catch (error) {
      setError(error && error.message ? error.message : 'Supabase初始化失败');
    }
    document.querySelector('.login-card').hidden = false;
    $('login-btn').disabled = false;
    $('guest-btn').disabled = false;
  }

  $('login-form').addEventListener('submit', async function (event) {
    event.preventDefault();
    setError('');
    $('login-btn').disabled = true;
    try {
      await DashAuth.login($('username').value, $('password').value);
      go();
    } catch (error) {
      $('login-btn').disabled = false;
      setError(error && error.message ? error.message : '登录失败');
    }
  });

  $('guest-btn').addEventListener('click', async function () {
    setError('');
    $('guest-btn').disabled = true;
    try {
      await DashAuth.loginAsGuest();
      go();
    } catch (error) {
      $('guest-btn').disabled = false;
      setError(error && error.message ? error.message : '游客访问失败');
    }
  });

  boot();
})();
